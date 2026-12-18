from collections import Counter
import random


class RotationInfeasibleError(ValueError):
    """Raised when no valid balanced mentor assignment satisfies exclusion rules."""


def compute_balanced_rotation(
    intern_ids: list[int],
    mentor_ids: list[int],
    excluded_mentor_by_intern: dict[int, set[int]] | None = None,
    rng: random.Random | None = None,
) -> list[tuple[int, int]]:
    """Assign each intern to exactly one mentor with balanced loads and no repeats.

    Works for any number of interns and mentors (0, 1, 7, 10, more mentors than interns).
    Guarantees max(load) - min(load) <= 1 across all provided mentors.
    Raises RotationInfeasibleError if no valid assignment exists.
    """
    if not intern_ids:
        return []
    if not mentor_ids:
        raise RotationInfeasibleError("No active mentors are available for assignment.")

    unique_interns = list(dict.fromkeys(intern_ids))
    unique_mentors = list(dict.fromkeys(mentor_ids))
    excluded = excluded_mentor_by_intern or {}
    rand = rng or random.Random()

    # Fast feasibility check per intern
    allowed_by_intern: dict[int, list[int]] = {}
    for iid in unique_interns:
        allowed = [mid for mid in unique_mentors if mid not in excluded.get(iid, set())]
        if not allowed:
            raise RotationInfeasibleError(
                f"Intern {iid} has no eligible mentor because all active mentors were excluded."
            )
        rand.shuffle(allowed)
        allowed_by_intern[iid] = allowed

    n_interns = len(unique_interns)
    n_mentors = len(unique_mentors)
    base_load = n_interns // n_mentors
    extra_count = n_interns % n_mentors

    # Shuffle order of interns and mentors for randomized fair previews
    shuffled_interns = list(unique_interns)
    rand.shuffle(shuffled_interns)

    shuffled_mentors = list(unique_mentors)
    rand.shuffle(shuffled_mentors)

    # First try a randomized extra-slot assignment; if exclusions block that specific
    # subset of mentors from taking +1 load, fall back to trying alternative subsets
    # via bounded attempts or exact slot search.
    attempt_orders: list[list[int]] = [shuffled_mentors]
    if extra_count > 0:
        for _ in range(min(30, n_mentors * 3)):
            candidate = list(unique_mentors)
            rand.shuffle(candidate)
            attempt_orders.append(candidate)

    for mentor_order in attempt_orders:
        slots: list[int] = []
        for idx, mid in enumerate(mentor_order):
            cap = base_load + (1 if idx < extra_count else 0)
            slots.extend([mid] * cap)

        matched = _bipartite_match(shuffled_interns, slots, allowed_by_intern)
        if matched is not None:
            # Return sorted by original intern_ids order for clean UI display
            result_map = dict(matched)
            return [(iid, result_map[iid]) for iid in unique_interns]

    # Deterministic fallback: search over mentor capacities [base_load .. base_load + 1]
    fallback = _backtracking_balanced_match(
        shuffled_interns, unique_mentors, allowed_by_intern, base_load, extra_count
    )
    if fallback is not None:
        return [(iid, fallback[iid]) for iid in unique_interns]

    raise RotationInfeasibleError(
        "No balanced mentor assignment is possible without repeating a previous mentor."
    )


def _bipartite_match(
    interns: list[int],
    slots: list[int],
    allowed_by_intern: dict[int, list[int]],
) -> list[tuple[int, int]] | None:
    """Find a perfect matching between interns and mentor slots using Kuhn's algorithm."""
    slot_to_intern: dict[int, int] = {}

    def dfs(intern_id: int, visited_slots: set[int]) -> bool:
        allowed_set = set(allowed_by_intern[intern_id])
        for slot_idx, mentor_id in enumerate(slots):
            if slot_idx in visited_slots or mentor_id not in allowed_set:
                continue
            visited_slots.add(slot_idx)
            if slot_idx not in slot_to_intern or dfs(slot_to_intern[slot_idx], visited_slots):
                slot_to_intern[slot_idx] = intern_id
                return True
        return False

    for iid in interns:
        if not dfs(iid, set()):
            return None

    return [(intern_id, slots[slot_idx]) for slot_idx, intern_id in slot_to_intern.items()]


def _backtracking_balanced_match(
    interns: list[int],
    mentors: list[int],
    allowed_by_intern: dict[int, list[int]],
    base_load: int,
    extra_count: int,
) -> dict[int, int] | None:
    """Exact bounded search when only specific mentors can absorb the extra +1 slot."""
    n_interns = len(interns)
    max_cap = base_load + (1 if extra_count > 0 else 0)
    ordered_interns = sorted(interns, key=lambda i: len(allowed_by_intern[i]))
    loads: dict[int, int] = {m: 0 for m in mentors}
    assignment: dict[int, int] = {}
    mentors_at_max = 0

    def solve(idx: int, at_max: int) -> bool:
        if idx == n_interns:
            return all(load >= base_load for load in loads.values())

        remaining = n_interns - idx
        # Prune if remaining interns cannot fill minimum base_load deficits
        deficit = sum(max(0, base_load - load) for load in loads.values())
        if deficit > remaining:
            return False

        iid = ordered_interns[idx]
        # Prefer mentors with lower current load to reach balance quickly
        candidates = sorted(allowed_by_intern[iid], key=lambda m: loads[m])
        for mid in candidates:
            cur = loads[mid]
            if cur >= max_cap:
                continue
            new_at_max = at_max + (1 if extra_count > 0 and cur + 1 == max_cap else 0)
            if extra_count > 0 and new_at_max > extra_count:
                continue
            loads[mid] = cur + 1
            assignment[iid] = mid
            if solve(idx + 1, new_at_max):
                return True
            loads[mid] = cur
            del assignment[iid]
        return False

    if solve(0, mentors_at_max):
        return assignment
    return None


def validate_and_warn_assignments(
    assignments: list[tuple[int, int]],
    active_intern_ids: set[int],
    active_mentor_ids: set[int],
    excluded_mentor_by_intern: dict[int, set[int]] | None = None,
) -> list[str]:
    """Validate final assignments before approval and return non-blocking warnings.

    Raises ValueError if active interns are missing/duplicated or if inactive people are used.
    Returns warning strings if a hand-edit repeats a previous mentor or unbalances loads.
    """
    excluded = excluded_mentor_by_intern or {}

    if not active_intern_ids:
        if assignments:
            raise ValueError("No active interns exist to assign.")
        return []

    if not active_mentor_ids:
        raise ValueError("At least one active mentor is required.")

    seen_interns: set[int] = set()
    for intern_id, mentor_id in assignments:
        if intern_id not in active_intern_ids:
            raise ValueError(f"Intern {intern_id} is not active for this rotation period.")
        if mentor_id not in active_mentor_ids:
            raise ValueError(f"Mentor {mentor_id} is not active.")
        if intern_id in seen_interns:
            raise ValueError(f"Intern {intern_id} appears more than once in assignments.")
        seen_interns.add(intern_id)

    missing = active_intern_ids - seen_interns
    if missing:
        raise ValueError(f"Missing assignments for active interns: {sorted(missing)}")

    warnings: list[str] = []
    for intern_id, mentor_id in assignments:
        if mentor_id in excluded.get(intern_id, set()):
            warnings.append(
                f"Intern {intern_id} is assigned to Mentor {mentor_id}, who mentored them in an earlier phase."
            )

    loads = Counter(mentor_id for _, mentor_id in assignments)
    all_loads = [loads.get(mid, 0) for mid in active_mentor_ids]
    if all_loads and (max(all_loads) - min(all_loads) > 1):
        warnings.append(
            f"Mentor loads are unbalanced (min {min(all_loads)}, max {max(all_loads)})."
        )

    return warnings

from collections import Counter
import random

import pytest

from app.domain.rotation import (
    RotationInfeasibleError,
    compute_balanced_rotation,
    validate_and_warn_assignments,
)


def test_rotation_empty_interns():
    assert compute_balanced_rotation([], [1, 2, 3]) == []


def test_rotation_no_mentors_raises():
    with pytest.raises(RotationInfeasibleError):
        compute_balanced_rotation([1, 2], [])


@pytest.mark.parametrize(
    "n_interns,n_mentors",
    [
        (1, 1),
        (1, 3),
        (3, 5),  # More mentors than interns
        (7, 3),  # 3, 2, 2
        (10, 4),  # 3, 3, 2, 2
        (14, 5),  # 3, 3, 3, 3, 2
    ],
)
def test_rotation_balances_any_cohort_size(n_interns, n_mentors):
    interns = list(range(1, n_interns + 1))
    mentors = list(range(101, 101 + n_mentors))
    rng = random.Random(42)

    pairs = compute_balanced_rotation(interns, mentors, rng=rng)
    assert len(pairs) == n_interns
    assert {iid for iid, _ in pairs} == set(interns)

    loads = Counter(mid for _, mid in pairs)
    all_loads = [loads.get(mid, 0) for mid in mentors]
    assert max(all_loads) - min(all_loads) <= 1


def test_rotation_phase_two_never_repeats_phase_one_mentor():
    interns = list(range(1, 11))
    mentors = [101, 102, 103, 104]
    rng = random.Random(7)

    phase1 = compute_balanced_rotation(interns, mentors, rng=rng)
    excluded = {iid: {mid} for iid, mid in phase1}
    phase2 = compute_balanced_rotation(interns, mentors, excluded_mentor_by_intern=excluded, rng=rng)

    p1_map = dict(phase1)
    p2_map = dict(phase2)
    for iid in interns:
        assert p1_map[iid] != p2_map[iid]

    loads = Counter(p2_map.values())
    all_loads = [loads.get(mid, 0) for mid in mentors]
    assert max(all_loads) - min(all_loads) <= 1


def test_rotation_infeasible_when_all_mentors_excluded():
    with pytest.raises(RotationInfeasibleError):
        compute_balanced_rotation(
            intern_ids=[1, 2],
            mentor_ids=[10],
            excluded_mentor_by_intern={1: {10}},
        )


def test_validate_and_warn_allows_hand_edits_with_warnings():
    warnings = validate_and_warn_assignments(
        assignments=[(1, 10), (2, 10), (3, 10)],
        active_intern_ids={1, 2, 3},
        active_mentor_ids={10, 20},
        excluded_mentor_by_intern={1: {10}},
    )
    assert len(warnings) == 2
    assert any("earlier phase" in w for w in warnings)
    assert any("unbalanced" in w for w in warnings)


def test_validate_rejects_missing_active_intern():
    with pytest.raises(ValueError, match="Missing assignments"):
        validate_and_warn_assignments(
            assignments=[(1, 10)],
            active_intern_ids={1, 2},
            active_mentor_ids={10, 20},
        )

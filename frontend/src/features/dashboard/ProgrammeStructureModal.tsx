import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
  useReactFlow,
} from "@xyflow/react";
import dagre from "dagre";
import { toPng } from "html-to-image";
import { ChevronDown, ChevronRight, Download, Search, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { StatusBadge, formatRoleLabel, internStatusVariant } from "../../components/StatusBadge";
import { ApiError, api } from "../../lib/api";

interface OrgData {
  phase: number;
  leaders: { id: number; name: string; role: string }[];
  mentors: {
    id: number;
    name: string;
    interns: { id: number; intern_code: string | null; name: string; status: string }[];
  }[];
  unassigned: { id: number; intern_code: string | null; name: string; status: string }[];
}

interface OrgNodeData extends Record<string, unknown> {
  label: string;
  subtitle?: string;
  tier: "leader" | "mentor" | "intern";
  status?: string;
  count?: number;
  collapsed?: boolean;
  highlighted?: boolean;
  onToggle?: () => void;
}

function OrgNodeCard({ data }: NodeProps<Node<OrgNodeData>>) {
  const tierStyles =
    data.tier === "leader"
      ? "border-primary bg-gradient-to-br from-sidebar-from to-sidebar-to text-white"
      : data.tier === "mentor"
      ? "border-primary-border bg-primary-soft text-primary-pressed"
      : "border-border-subtle bg-surface text-ink";

  return (
    <div
      className={`min-w-[180px] max-w-[210px] rounded-xl border px-3 py-2 shadow-card transition ${tierStyles} ${
        data.highlighted ? "ring-4 ring-sidebar-accent shadow-modal" : ""
      }`}
    >
      <Handle type="target" position={Position.Top} className="!bg-primary" />
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-bold">{data.label}</div>
          {data.subtitle && (
            <div
              className={`truncate text-[10px] ${
                data.tier === "leader" ? "text-sidebar-muted" : "text-ink-muted"
              }`}
            >
              {data.subtitle}
            </div>
          )}
        </div>
        {data.tier === "mentor" && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              data.onToggle?.();
            }}
            title={data.collapsed ? "Expand interns" : "Collapse interns"}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-bold text-primary-pressed border border-primary-border hover:bg-primary hover:text-white"
          >
            <span>{data.count ?? 0}</span>
            {data.collapsed ? (
              <ChevronRight className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
        )}
        {data.tier === "intern" && data.status && (
          <StatusBadge label={data.status} variant={internStatusVariant(data.status)} />
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-primary" />
    </div>
  );
}

const NODE_TYPES = { orgNode: OrgNodeCard };

function layoutGraph(nodes: Node<OrgNodeData>[], edges: Edge[]) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "TB", nodesep: 28, ranksep: 65 });

  for (const n of nodes) {
    g.setNode(n.id, { width: 205, height: 60 });
  }
  for (const e of edges) {
    g.setEdge(e.source, e.target);
  }
  dagre.layout(g);

  return {
    nodes: nodes.map((n) => {
      const pos = g.node(n.id);
      return {
        ...n,
        position: { x: pos.x - 102, y: pos.y - 30 },
      };
    }),
    edges,
  };
}

function OrgFlowCanvas({
  orgData,
  search,
  collapsedMentors,
  setCollapsedMentors,
}: {
  orgData: OrgData;
  search: string;
  collapsedMentors: Record<number, boolean>;
  setCollapsedMentors: React.Dispatch<React.SetStateAction<Record<number, boolean>>>;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { fitView } = useReactFlow();
  const q = search.trim().toLowerCase();

  const { nodes, edges } = useMemo(() => {
    const rawNodes: Node<OrgNodeData>[] = [];
    const rawEdges: Edge[] = [];

    for (const leader of orgData.leaders) {
      const id = `leader-${leader.id}`;
      rawNodes.push({
        id,
        type: "orgNode",
        position: { x: 0, y: 0 },
        data: {
          label: leader.name,
          subtitle: formatRoleLabel(leader.role),
          tier: "leader",
          highlighted: Boolean(q && leader.name.toLowerCase().includes(q)),
        },
      });
    }

    const rootLeaderId = orgData.leaders[0] ? `leader-${orgData.leaders[0].id}` : null;
    if (orgData.leaders.length > 1) {
      for (const l of orgData.leaders.slice(1)) {
        rawEdges.push({
          id: `e-lead-${l.id}`,
          source: rootLeaderId!,
          target: `leader-${l.id}`,
          type: "smoothstep",
        });
      }
    }

    const parentLeaderId =
      orgData.leaders.length > 1
        ? `leader-${orgData.leaders[orgData.leaders.length - 1].id}`
        : rootLeaderId;

    for (const m of orgData.mentors) {
      const mNodeId = `mentor-${m.id}`;
      const isCollapsed = Boolean(collapsedMentors[m.id]);
      rawNodes.push({
        id: mNodeId,
        type: "orgNode",
        position: { x: 0, y: 0 },
        data: {
          label: m.name,
          subtitle: "Mentor",
          tier: "mentor",
          count: m.interns.length,
          collapsed: isCollapsed,
          highlighted: Boolean(q && m.name.toLowerCase().includes(q)),
          onToggle: () =>
            setCollapsedMentors((prev) => ({ ...prev, [m.id]: !prev[m.id] })),
        },
      });

      if (parentLeaderId) {
        rawEdges.push({
          id: `e-${parentLeaderId}-${mNodeId}`,
          source: parentLeaderId,
          target: mNodeId,
          type: "smoothstep",
        });
      }

      if (!isCollapsed) {
        for (const intern of m.interns) {
          const iNodeId = `intern-${m.id}-${intern.id}`;
          const matchesSearch = Boolean(
            q &&
              (intern.name.toLowerCase().includes(q) ||
                (intern.intern_code || "").toLowerCase().includes(q))
          );
          rawNodes.push({
            id: iNodeId,
            type: "orgNode",
            position: { x: 0, y: 0 },
            data: {
              label: intern.name,
              subtitle: intern.intern_code || `#${intern.id}`,
              tier: "intern",
              status: intern.status,
              highlighted: matchesSearch,
            },
          });
          rawEdges.push({
            id: `e-${mNodeId}-${iNodeId}`,
            source: mNodeId,
            target: iNodeId,
            type: "smoothstep",
          });
        }
      }
    }

    return layoutGraph(rawNodes, rawEdges);
  }, [orgData, q, collapsedMentors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fitView({ padding: 0.18, duration: 250 });
    }, 60);
    return () => clearTimeout(timer);
  }, [nodes.length, orgData.phase, fitView]);

  async function handleExportPng() {
    if (!containerRef.current) return;
    const dataUrl = await toPng(containerRef.current, { pixelRatio: 2 });
    const link = document.createElement("a");
    link.download = `programme-structure-phase-${orgData.phase}.png`;
    link.href = dataUrl;
    link.click();
  }

  return (
    <div className="space-y-2.5">
      <div className="flex justify-end">
        <button type="button" onClick={handleExportPng} className="btn-secondary px-3 py-1.5 text-xs">
          <Download className="h-3.5 w-3.5" />
          Export PNG
        </button>
      </div>
      <div
        ref={containerRef}
        className="h-[62vh] w-full overflow-hidden rounded-xl border border-border-subtle bg-page"
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          className="!bg-page"
          fitView
          minZoom={0.2}
          maxZoom={1.6}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1} color="currentColor" className="text-border-strong" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}

export function ProgrammeStructureModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<1 | 2>(1);
  const [orgData, setOrgData] = useState<OrgData | null>(null);
  const [search, setSearch] = useState("");
  const [collapsedMentors, setCollapsedMentors] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    api
      .get<OrgData>(`/dashboard/org-chart?phase=${phase}`)
      .then((res) => {
        setOrgData(res);
        setCollapsedMentors({});
      })
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Failed to load programme structure.")
      )
      .finally(() => setLoading(false));
  }, [open, phase]);

  return (
    <Modal open={open} title="Programme Structure" onClose={onClose} maxWidthClass="max-w-6xl">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border-subtle bg-surface-subtle p-1 gap-1">
            <button
              type="button"
              onClick={() => setPhase(1)}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                phase === 1
                  ? "bg-gradient-to-r from-primary to-primary-hover text-white shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Phase 1
            </button>
            <button
              type="button"
              onClick={() => setPhase(2)}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                phase === 2
                  ? "bg-gradient-to-r from-primary to-primary-hover text-white shadow-sm"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Phase 2
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <input
                className="field-input py-1.5 pl-8 text-xs"
                placeholder="Highlight name or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {orgData && (
              <button
                type="button"
                className="btn-secondary px-2.5 py-1.5 text-xs"
                onClick={() => {
                  const anyExpanded = orgData.mentors.some((m) => !collapsedMentors[m.id]);
                  const next: Record<number, boolean> = {};
                  for (const m of orgData.mentors) next[m.id] = anyExpanded;
                  setCollapsedMentors(next);
                }}
              >
                <Users className="h-3.5 w-3.5" />
                {orgData.mentors.some((m) => !collapsedMentors[m.id])
                  ? "Collapse All"
                  : "Expand All"}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger-ink">
            {error}
          </div>
        )}
        {loading && <div className="h-[55vh] animate-pulse rounded-xl bg-surface-subtle" />}

        {!loading && orgData && (
          <ReactFlowProvider>
            <OrgFlowCanvas
              orgData={orgData}
              search={search}
              collapsedMentors={collapsedMentors}
              setCollapsedMentors={setCollapsedMentors}
            />
          </ReactFlowProvider>
        )}
      </div>
    </Modal>
  );
}

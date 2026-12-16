/**
 * Tab 3 — Component 1 Canonical Unified IR Graph viewer.
 * Uses `@xyflow/react` and `dagre` to auto-layout extracted entities,
 * implicit AI-inferred foreign keys, mixed-type flags, and PII field counts.
 */

import { useMemo } from 'react';
import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    MarkerType,
} from '@xyflow/react';
import type { Node, Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';
import { Network } from 'lucide-react';
import { useNexusStore } from '../../store/useNexusStore';

/** Fixed node dimensions passed to Dagre so auto-layout spacing stays consistent. */
const NODE_WIDTH = 220;
const NODE_HEIGHT = 86;

/** Renders the interactive Unified IR entity-relationship graph or an empty-state prompt. */
export function IrGraphViewer() {
    const irEntities = useNexusStore((s) => s.irEntities);
    const irEdges = useNexusStore((s) => s.irEdges);
    const theme = useNexusStore((s) => s.theme);
    const isDark = theme === 'dark';

    // Recompute Dagre left-to-right graph layout only when IR entities or edges change.
    const { nodes, edges } = useMemo(() => {
        if (irEntities.length === 0) {
            return { nodes: [] as Node[], edges: [] as Edge[] };
        }

        const dagreGraph = new dagre.graphlib.Graph();
        dagreGraph.setDefaultEdgeLabel(() => ({}));
        dagreGraph.setGraph({ rankdir: 'LR', nodesep: 60, ranksep: 120 });

        irEntities.forEach((entity) => {
            dagreGraph.setNode(entity.entity_id, { width: NODE_WIDTH, height: NODE_HEIGHT });
        });

        irEdges.forEach((edge) => {
            dagreGraph.setEdge(edge.source_entity, edge.target_entity);
        });

        dagre.layout(dagreGraph);

        const layoutedNodes: Node[] = irEntities.map((entity) => {
            const pos = dagreGraph.node(entity.entity_id);
            return {
                id: entity.entity_id,
                // Dagre returns node center coordinates; shift by half size for ReactFlow's top-left origin.
                position: {
                    x: (pos?.x ?? 0) - NODE_WIDTH / 2,
                    y: (pos?.y ?? 0) - NODE_HEIGHT / 2,
                },
                data: {
                    label: (
                        <div className="text-left">
                            <div className="font-bold text-xs text-blue-600 dark:text-sky-300">{entity.name}</div>
                            <div className="text-[10px] text-slate-500 dark:text-blue-200/70 mt-0.5">
                                {entity.semantic_role} • {entity.record_count.toLocaleString()} rows
                            </div>
                            <div className="flex gap-1.5 mt-1 text-[10px]">
                                {entity.pii_field_count > 0 && (
                                    <span className="px-1.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300">
                                        PII: {entity.pii_field_count}
                                    </span>
                                )}
                                {entity.has_type_conflict && (
                                    <span className="px-1.5 rounded bg-rose-500/20 text-rose-700 dark:text-rose-300">
                                        Mixed Types
                                    </span>
                                )}
                            </div>
                        </div>
                    ),
                },
                style: {
                    width: NODE_WIDTH,
                    background: isDark ? '#0b1533' : '#ffffff',
                    color: isDark ? '#f8fafc' : '#0f172a',
                    border: isDark ? '1px solid #243d78' : '1px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '10px',
                },
            };
        });

        const layoutedEdges: Edge[] = irEdges.map((edge) => ({
            id: edge.edge_id,
            source: edge.source_entity,
            target: edge.target_entity,
            label: `${edge.label} (${edge.cardinality})`,
            // Highlight Agentic AI-inferred relationships with animated purple edges.
            animated: edge.origin === 'AGENTIC_INFERRED_FK',
            markerEnd: { type: MarkerType.ArrowClosed, color: isDark ? '#38bdf8' : '#2563eb' },
            style: {
                stroke: edge.origin === 'AGENTIC_INFERRED_FK' ? '#a855f7' : isDark ? '#38bdf8' : '#2563eb',
                strokeWidth: 1.5,
            },
            labelStyle: { fill: isDark ? '#cbd5e1' : '#334155', fontSize: 10 },
            labelBgStyle: { fill: isDark ? '#060d1f' : '#f8fafc' },
        }));

        return { nodes: layoutedNodes, edges: layoutedEdges };
    }, [irEntities, irEdges, isDark]);

    if (irEntities.length === 0) {
        return (
            <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl p-12 text-center space-y-2 shadow-sm dark:shadow-none">
                <Network className="w-8 h-8 text-slate-400 dark:text-blue-300/45 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-800 dark:text-blue-100">
                    No Unified IR Graph Loaded
                </h3>
                <p className="text-xs text-slate-500 dark:text-blue-200/65 max-w-md mx-auto">
                    Run a migration job from Tab 1 to inspect Component 1&apos;s extracted entities, inferred foreign keys, and inline PII tags.
                </p>
            </div>
        );
    }

    return (
        <div className="bg-white dark:bg-[#0b1533] border border-slate-200 dark:border-[#1b2f5c] rounded-xl overflow-hidden shadow-sm dark:shadow-none">
            <div className="p-4 border-b border-slate-200 dark:border-[#1b2f5c] flex items-center justify-between">
                <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Component 1: Canonical Unified IR Graph
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-blue-200/70">
                        Purple animated edges indicate Agentic AI-inferred logical foreign keys.
                    </p>
                </div>
                <span className="text-xs font-mono text-slate-500 dark:text-blue-200/70">
                    {irEntities.length} Entities • {irEdges.length} Relationships
                </span>
            </div>

            <div className="h-[520px] w-full bg-slate-50 dark:bg-[#060d1f]">
                <ReactFlow nodes={nodes} edges={edges} fitView>
                    <Background color={isDark ? '#1b2f5c' : '#cbd5e1'} gap={20} />
                    <Controls />
                    <MiniMap
                        nodeColor={isDark ? '#38bdf8' : '#2563eb'}
                        maskColor={isDark ? 'rgba(6, 13, 31, 0.8)' : 'rgba(241, 245, 249, 0.8)'}
                    />
                </ReactFlow>
            </div>
        </div>
    );
}

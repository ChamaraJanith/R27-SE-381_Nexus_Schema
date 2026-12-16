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
                            <div className="font-bold text-xs text-teal-300">{entity.name}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                                {entity.semantic_role} • {entity.record_count.toLocaleString()} rows
                            </div>
                            <div className="flex gap-1.5 mt-1 text-[10px]">
                                {entity.pii_field_count > 0 && (
                                    <span className="px-1.5 rounded bg-amber-500/20 text-amber-300">
                                        PII: {entity.pii_field_count}
                                    </span>
                                )}
                                {entity.has_type_conflict && (
                                    <span className="px-1.5 rounded bg-rose-500/20 text-rose-300">
                                        Mixed Types
                                    </span>
                                )}
                            </div>
                        </div>
                    ),
                },
                style: {
                    width: NODE_WIDTH,
                    background: '#0f172a',
                    color: '#f8fafc',
                    border: '1px solid #334155',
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
            markerEnd: { type: MarkerType.ArrowClosed, color: '#2dd4bf' },
            style: {
                stroke: edge.origin === 'AGENTIC_INFERRED_FK' ? '#a855f7' : '#2dd4bf',
                strokeWidth: 1.5,
            },
            labelStyle: { fill: '#cbd5e1', fontSize: 10 },
            labelBgStyle: { fill: '#020617' },
        }));

        return { nodes: layoutedNodes, edges: layoutedEdges };
    }, [irEntities, irEdges]);

    if (irEntities.length === 0) {
        return (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-2">
                <Network className="w-8 h-8 text-slate-600 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-300">
                    No Unified IR Graph Loaded
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Run a migration job from Tab 1 to inspect Component 1&apos;s extracted entities, inferred foreign keys, and inline PII tags.
                </p>
            </div>
        );
    }

    return (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <div>
                    <h2 className="text-sm font-semibold text-white">
                        Component 1: Canonical Unified IR Graph
                    </h2>
                    <p className="text-xs text-slate-400">
                        Purple animated edges indicate Agentic AI-inferred logical foreign keys.
                    </p>
                </div>
                <span className="text-xs font-mono text-slate-400">
                    {irEntities.length} Entities • {irEdges.length} Relationships
                </span>
            </div>

            <div className="h-[520px] w-full bg-slate-950">
                <ReactFlow nodes={nodes} edges={edges} fitView>
                    <Background color="#1e293b" gap={20} />
                    <Controls />
                    <MiniMap nodeColor="#14b8a6" maskColor="rgba(2, 6, 23, 0.8)" />
                </ReactFlow>
            </div>
        </div>
    );
}

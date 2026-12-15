import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Eraser,
  Flag,
  GitBranch,
  GripVertical,
  Heading,
  LayoutGrid,
  Link2,
  Maximize,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getStartFieldIndex, isPathwayNodeField, isQuestionField, resolveNextFieldTarget } from '../lib/formSubmission';
import type { AnswerValue, DriveFileItem, FormField, FormOption, FormSection, NodePosition, ParsedForm } from '../types/form';
import { ImportFromFormModal } from './ImportFromFormModal';

interface PathwayTreeBuilderProps {
  draftForm: ParsedForm | null;
  token: string | null;
  driveForms: DriveFileItem[];
  submitNodePosition?: NodePosition;
  onUpdatePathways: (updatedForm: ParsedForm, nextSubmitPos?: NodePosition) => void;
  onOpenDriveLibrary: () => void;
  onLaunchKiosk: () => void;
}

interface LinkingSource {
  fieldId: string;
  optionIndex?: number;
  label: string;
  color: string;
}

interface DragArrowState {
  sourceFieldId: string;
  optionIndex?: number;
  label: string;
  color: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  hoveredTargetId: string | null;
}

interface GraphEdge {
  id: string;
  fromFieldId: string;
  toId: string; // FormField.id or '__SUBMIT__'
  optionIndex?: number;
  label?: string;
  kind: 'branch' | 'default' | 'sequential' | 'submit';
  color: string;
  pathTagId?: string;
  startOffsetY: number;
}

interface PathTreeSummary {
  id: string;
  color: string;
  sourceFieldId: string;
  optionIndex: number;
  choiceLabel: string;
  targetId: string;
  nodeIds: string[];
}

// Exact fixed node geometry so lines ALWAYS attach dead-center from dot to dot
const NODE_WIDTH = 292;
const SUBMIT_NODE_WIDTH = 240;
const SUBMIT_NODE_HEIGHT = 86;
const SUBMIT_INPUT_DOT_Y = 38;
const SUBMIT_NODE_ID = '__SUBMIT__';

const SECTION_BAR_HEIGHT = 28;
const HEADER_HEIGHT = 64;
const INPUT_DOT_Y = SECTION_BAR_HEIGHT + HEADER_HEIGHT / 2; // 60px from card top
const OPTION_ROW_HEIGHT = 32;
const FOOTER_ROW_HEIGHT = 34;

const PATH_PALETTE = [
  '#2563EB', // Cobalt Blue
  '#059669', // Emerald Green
  '#7C3AED', // Violet
  '#D97706', // Amber
  '#E11D48', // Rose
  '#0891B2', // Cyan
  '#4F46E5', // Indigo
  '#0D9488', // Teal
];

function getEffectiveOptionTargetId(
  form: ParsedForm,
  field: FormField,
  optIndex: number,
  placedFields: FormField[]
): string | null {
  const opt = field.options?.[optIndex];
  if (!opt) return null;
  if (opt.goToFieldId) {
    if (opt.goToFieldId === SUBMIT_NODE_ID) return SUBMIT_NODE_ID;
    if (placedFields.some((f) => f.id === opt.goToFieldId)) return opt.goToFieldId;
    return null;
  }
  if (typeof opt.goToSectionId === 'number') {
    if (opt.goToSectionId === -2) return SUBMIT_NODE_ID;
    if (opt.goToSectionId > 0) {
      const sec = form.sections.find((s) => s.id === opt.goToSectionId);
      if (sec) {
        const first = placedFields.find((f) => f.sectionIndex === sec.index);
        if (first) return first.id;
      }
    }
  }
  return null;
}

function getExactNodeHeight(field: FormField): number {
  const isBranchable = field.type === 'multiple_choice' || field.type === 'dropdown';
  const optCount = isBranchable ? field.options?.length ?? 0 : 0;
  return SECTION_BAR_HEIGHT + HEADER_HEIGHT + optCount * OPTION_ROW_HEIGHT + FOOTER_ROW_HEIGHT;
}

function getFooterPortOffsetY(field: FormField): number {
  const isBranchable = field.type === 'multiple_choice' || field.type === 'dropdown';
  const optCount = isBranchable ? field.options?.length ?? 0 : 0;
  return SECTION_BAR_HEIGHT + HEADER_HEIGHT + optCount * OPTION_ROW_HEIGHT + FOOTER_ROW_HEIGHT / 2;
}

function getOptionPortOffsetY(optIndex: number): number {
  return SECTION_BAR_HEIGHT + HEADER_HEIGHT + optIndex * OPTION_ROW_HEIGHT + OPTION_ROW_HEIGHT / 2;
}

function computeTargetAnchor(
  x1: number,
  y1: number,
  targetPos: NodePosition,
  targetWidth: number,
  targetHeight: number,
  isSubmitTarget: boolean
): { x2: number; y2: number } {
  const inputDotY = isSubmitTarget ? SUBMIT_INPUT_DOT_Y : INPUT_DOT_Y;
  const tx = targetPos.x;
  const ty = targetPos.y;

  // Target is to the right of source output dot -> connect straight into left Input Dot rim
  if (tx >= x1 - 14) {
    return { x2: tx - 6, y2: ty + inputDotY };
  }
  // Target is directly below -> connect into top center
  if (ty >= y1 + 12 && Math.abs(tx + targetWidth / 2 - x1) < targetWidth * 0.85) {
    return { x2: tx + targetWidth / 2, y2: ty - 2 };
  }
  // Target is directly above -> connect into bottom center
  if (ty + targetHeight <= y1 - 12 && Math.abs(tx + targetWidth / 2 - x1) < targetWidth * 0.85) {
    return { x2: tx + targetWidth / 2, y2: ty + targetHeight + 2 };
  }
  // Target is to the left (backward loop) -> connect into right edge
  return { x2: tx + targetWidth + 4, y2: ty + inputDotY };
}

function computeDagLayout(
  form: ParsedForm,
  placedFields: FormField[]
): { positions: Record<string, NodePosition>; submitPos: NodePosition } {
  if (placedFields.length === 0) {
    return { positions: {}, submitPos: { x: 460, y: 120 } };
  }

  const adj = new Map<string, string[]>();
  const primaryParent = new Map<string, { parentId: string; portOffsetY: number }>();

  placedFields.forEach((f, idx) => {
    const targets: string[] = [];
    if ((f.type === 'multiple_choice' || f.type === 'dropdown') && f.options) {
      f.options.forEach((_, oi) => {
        const t = getEffectiveOptionTargetId(form, f, oi, placedFields);
        if (t && t !== SUBMIT_NODE_ID && !targets.includes(t)) {
          targets.push(t);
          if (!primaryParent.has(t)) {
            primaryParent.set(t, { parentId: f.id, portOffsetY: getOptionPortOffsetY(oi) });
          }
        }
      });
    }
    if (
      f.defaultNextFieldId &&
      f.defaultNextFieldId !== SUBMIT_NODE_ID &&
      placedFields.some((pf) => pf.id === f.defaultNextFieldId)
    ) {
      if (!targets.includes(f.defaultNextFieldId)) {
        targets.push(f.defaultNextFieldId);
        if (!primaryParent.has(f.defaultNextFieldId)) {
          primaryParent.set(f.defaultNextFieldId, {
            parentId: f.id,
            portOffsetY: getFooterPortOffsetY(f),
          });
        }
      }
    } else if (!f.defaultNextFieldId && idx + 1 < placedFields.length) {
      const seqId = placedFields[idx + 1].id;
      if (!targets.includes(seqId)) {
        targets.push(seqId);
        if (!primaryParent.has(seqId)) {
          primaryParent.set(seqId, {
            parentId: f.id,
            portOffsetY: getFooterPortOffsetY(f),
          });
        }
      }
    }
    adj.set(f.id, targets);
  });

  const startIdx = getStartFieldIndex(form, placedFields);
  const startField = placedFields[startIdx] ?? placedFields[0];

  const layerMap = new Map<string, number>();
  const queue: string[] = [startField.id];
  layerMap.set(startField.id, 0);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currLayer = layerMap.get(curr) ?? 0;
    for (const nextId of adj.get(curr) ?? []) {
      if (!layerMap.has(nextId)) {
        layerMap.set(nextId, currLayer + 1);
        queue.push(nextId);
      }
    }
  }

  let maxLayer = 0;
  layerMap.forEach((l) => {
    if (l > maxLayer) maxLayer = l;
  });

  const orphanIds: string[] = [];
  placedFields.forEach((f) => {
    if (!layerMap.has(f.id)) orphanIds.push(f.id);
  });

  const columns = new Map<number, FormField[]>();
  placedFields.forEach((f) => {
    const l = layerMap.get(f.id);
    if (l !== undefined) {
      const list = columns.get(l) ?? [];
      list.push(f);
      columns.set(l, list);
    }
  });

  const positions: Record<string, NodePosition> = {};
  const colWidth = 390;
  let maxBottomY = 0;

  Array.from(columns.entries())
    .sort((a, b) => a[0] - b[0])
    .forEach(([colIdx, fields]) => {
      let minNextY = 56;
      fields.forEach((f) => {
        const parentInfo = primaryParent.get(f.id);
        let idealY = minNextY;
        if (fields.length === 1 && parentInfo && positions[parentInfo.parentId]) {
          // Align left Input Dot cleanly to parent's output port so straight arrow is 100% horizontal!
          idealY = Math.max(40, positions[parentInfo.parentId].y + parentInfo.portOffsetY - INPUT_DOT_Y);
        }
        const y = Math.max(minNextY, idealY);
        positions[f.id] = { x: 56 + colIdx * colWidth, y };
        const h = getExactNodeHeight(f);
        minNextY = y + h + 48;
        if (y + h > maxBottomY) maxBottomY = y + h;
      });
    });

  if (orphanIds.length > 0) {
    orphanIds.forEach((id, idx) => {
      positions[id] = {
        x: 56 + idx * colWidth,
        y: Math.max(320, maxBottomY + 64),
      };
    });
  }

  // Align Submit node horizontally with last layer's first node output dot
  const lastColFields = columns.get(maxLayer) ?? [];
  const lastPrimary = lastColFields[0];
  const lastPrimaryPos = lastPrimary ? positions[lastPrimary.id] : undefined;
  const submitY =
    lastPrimary && lastPrimaryPos
      ? Math.max(40, lastPrimaryPos.y + getFooterPortOffsetY(lastPrimary) - SUBMIT_INPUT_DOT_Y)
      : 100;

  const submitPos: NodePosition = {
    x: 56 + (maxLayer + 1) * colWidth,
    y: submitY,
  };

  return { positions, submitPos };
}

export const PathwayTreeBuilder: React.FC<PathwayTreeBuilderProps> = ({
  draftForm,
  token,
  driveForms,
  submitNodePosition,
  onUpdatePathways,
  onOpenDriveLibrary,
  onLaunchKiosk,
}) => {
  const allNodes = useMemo(
    () => (draftForm ? draftForm.fields.filter(isPathwayNodeField) : []),
    [draftForm]
  );

  const placedFields = useMemo(
    () => allNodes.filter((f) => f.inPathwayTree !== false),
    [allNodes]
  );

  const unplacedCount = allNodes.length - placedFields.length;

  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [highlightedPathId, setHighlightedPathId] = useState<string | null>(null);
  const [linkingSource, setLinkingSource] = useState<LinkingSource | null>(null);
  const [dragArrow, setDragArrow] = useState<DragArrowState | null>(null);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState<NodePosition>({ x: 0, y: 0 });
  const [simAnswers, setSimAnswers] = useState<Record<string, AnswerValue>>({});
  const [showSimulator, setShowSimulator] = useState(false);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const dragNodeRef = useRef<{
    kind: 'node' | 'submit' | 'pan';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (placedFields.length > 0) {
      setSelectedFieldId((prev) =>
        prev && placedFields.some((f) => f.id === prev) ? prev : placedFields[0].id
      );
    } else if (allNodes.length > 0) {
      setSelectedFieldId((prev) =>
        prev && allNodes.some((f) => f.id === prev) ? prev : allNodes[0].id
      );
    } else {
      setSelectedFieldId(null);
    }
  }, [draftForm?.formId, draftForm?.title, placedFields, allNodes]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLinkingSource(null);
        setDragArrow(null);
        setSelectedEdgeId(null);
        setHighlightedPathId(null);
        setEditingNodeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const autoLayout = useMemo(() => {
    if (!draftForm) return { positions: {}, submitPos: { x: 460, y: 120 } };
    return computeDagLayout(draftForm, placedFields);
  }, [draftForm, placedFields]);

  const nodePositions = useMemo(() => {
    const map: Record<string, NodePosition> = {};
    placedFields.forEach((f) => {
      map[f.id] = f.nodePosition ?? autoLayout.positions[f.id] ?? { x: 64, y: 64 };
    });
    return map;
  }, [placedFields, autoLayout.positions]);

  const effectiveSubmitPos = submitNodePosition ?? autoLayout.submitPos;

  const startFieldId = useMemo(() => {
    if (!draftForm || placedFields.length === 0) return null;
    if (draftForm.pathwayStartFieldId && placedFields.some((f) => f.id === draftForm.pathwayStartFieldId)) {
      return draftForm.pathwayStartFieldId;
    }
    return placedFields[0].id;
  }, [draftForm, placedFields]);

  // Helper: get section title for a node
  const getSectionTitle = useCallback(
    (sectionIndex: number): string => {
      if (!draftForm) return `Section ${sectionIndex + 1}`;
      const sec = draftForm.sections.find((s) => s.index === sectionIndex);
      return sec?.title?.trim() || `Section ${sectionIndex + 1}`;
    },
    [draftForm]
  );

  // Assign distinct colors to each explicit answer branch and propagate downstream
  const { optionColorMap, pathTrees, nodePathColors, edges } = useMemo(() => {
    const optColors = new Map<string, string>();
    const summaries: PathTreeSummary[] = [];
    const nodeColors = new Map<string, { pathId: string; color: string }[]>();
    const edgeList: GraphEdge[] = [];

    if (!draftForm || placedFields.length === 0) {
      return {
        optionColorMap: optColors,
        pathTrees: summaries,
        nodePathColors: nodeColors,
        edges: edgeList,
      };
    }

    let paletteCursor = 0;

    placedFields.forEach((f) => {
      const isBranchable = f.type === 'multiple_choice' || f.type === 'dropdown';
      if (!isBranchable || !f.options) return;

      f.options.forEach((opt, oi) => {
        const targetId = getEffectiveOptionTargetId(draftForm, f, oi, placedFields);
        if (targetId) {
          const color = PATH_PALETTE[paletteCursor % PATH_PALETTE.length];
          paletteCursor += 1;
          const pathId = `${f.id}__opt_${oi}`;
          optColors.set(pathId, color);

          const downstreamNodeIds: string[] = [];
          const visited = new Set<string>([f.id]);
          let currId: string | null = targetId;

          while (currId && currId !== SUBMIT_NODE_ID && !visited.has(currId)) {
            visited.add(currId);
            downstreamNodeIds.push(currId);
            const list = nodeColors.get(currId) ?? [];
            list.push({ pathId, color });
            nodeColors.set(currId, list);

            const currField = placedFields.find((pf) => pf.id === currId);
            if (!currField) break;

            if (currField.defaultNextFieldId) {
              currId =
                currField.defaultNextFieldId === SUBMIT_NODE_ID ||
                placedFields.some((pf) => pf.id === currField.defaultNextFieldId)
                  ? currField.defaultNextFieldId
                  : null;
            } else {
              const currIdx = placedFields.findIndex((pf) => pf.id === currId);
              currId =
                currIdx >= 0 && currIdx + 1 < placedFields.length
                  ? placedFields[currIdx + 1].id
                  : SUBMIT_NODE_ID;
            }
          }

          summaries.push({
            id: pathId,
            color,
            sourceFieldId: f.id,
            optionIndex: oi,
            choiceLabel: opt.isOther ? 'Other' : opt.label,
            targetId,
            nodeIds: downstreamNodeIds,
          });
        }
      });
    });

    const getNodeInheritedPath = (fieldId: string): { pathId?: string; color?: string } => {
      const entries = nodeColors.get(fieldId);
      if (!entries || entries.length === 0) return {};
      if (entries.length === 1) return { pathId: entries[0].pathId, color: entries[0].color };
      return {};
    };

    placedFields.forEach((f, idx) => {
      const isBranchable = f.type === 'multiple_choice' || f.type === 'dropdown';
      let hasOptionBranches = false;

      if (isBranchable && f.options) {
        f.options.forEach((opt, oi) => {
          const targetId = getEffectiveOptionTargetId(draftForm, f, oi, placedFields);
          if (targetId) {
            hasOptionBranches = true;
            const pathId = `${f.id}__opt_${oi}`;
            const branchColor = optColors.get(pathId) ?? '#2563EB';
            edgeList.push({
              id: `${f.id}__opt_${oi}__${targetId}`,
              fromFieldId: f.id,
              toId: targetId,
              optionIndex: oi,
              label: opt.isOther ? 'Other' : opt.label,
              kind: targetId === SUBMIT_NODE_ID ? 'submit' : 'branch',
              color: branchColor,
              pathTagId: pathId,
              startOffsetY: getOptionPortOffsetY(oi),
            });
          }
        });
      }

      const footerOffsetY = getFooterPortOffsetY(f);
      const inherited = getNodeInheritedPath(f.id);

      const validDefaultTarget =
        f.defaultNextFieldId === SUBMIT_NODE_ID ||
        (f.defaultNextFieldId && placedFields.some((pf) => pf.id === f.defaultNextFieldId))
          ? f.defaultNextFieldId
          : null;

      if (validDefaultTarget) {
        edgeList.push({
          id: `${f.id}__default__${validDefaultTarget}`,
          fromFieldId: f.id,
          toId: validDefaultTarget,
          label: hasOptionBranches ? 'Otherwise' : undefined,
          kind: validDefaultTarget === SUBMIT_NODE_ID ? 'submit' : 'default',
          color: inherited.color ?? (validDefaultTarget === SUBMIT_NODE_ID ? '#059669' : '#334155'),
          pathTagId: inherited.pathId,
          startOffsetY: footerOffsetY,
        });
      } else {
        const nextSequential = placedFields[idx + 1];
        const seqTarget = nextSequential ? nextSequential.id : SUBMIT_NODE_ID;
        edgeList.push({
          id: `${f.id}__seq__${seqTarget}`,
          fromFieldId: f.id,
          toId: seqTarget,
          label: hasOptionBranches ? 'Otherwise' : undefined,
          kind: seqTarget === SUBMIT_NODE_ID ? 'submit' : 'sequential',
          color: inherited.color ?? (seqTarget === SUBMIT_NODE_ID ? '#059669' : '#94A3B8'),
          pathTagId: inherited.pathId,
          startOffsetY: footerOffsetY,
        });
      }
    });

    return {
      optionColorMap: optColors,
      pathTrees: summaries,
      nodePathColors: nodeColors,
      edges: edgeList,
    };
  }, [draftForm, placedFields]);

  // Reachability & live simulated path trace from Start node
  const { reachableIds, simulatedFieldIds, simulatedEdgeIds } = useMemo(() => {
    const reachable = new Set<string>();
    const simFields = new Set<string>();
    const simEdges = new Set<string>();

    if (!draftForm || placedFields.length === 0 || !startFieldId) {
      return { reachableIds: reachable, simulatedFieldIds: simFields, simulatedEdgeIds: simEdges };
    }

    const queue = [startFieldId];
    reachable.add(startFieldId);
    while (queue.length > 0) {
      const currId = queue.shift()!;
      for (const e of edges) {
        if (e.fromFieldId === currId && e.toId !== SUBMIT_NODE_ID && !reachable.has(e.toId)) {
          reachable.add(e.toId);
          queue.push(e.toId);
        }
      }
    }

    let cursorIdx = placedFields.findIndex((f) => f.id === startFieldId);
    if (cursorIdx === -1) cursorIdx = 0;
    const seen = new Set<string>();

    while (cursorIdx >= 0 && cursorIdx < placedFields.length && !seen.has(placedFields[cursorIdx].id)) {
      const curr = placedFields[cursorIdx];
      seen.add(curr.id);
      simFields.add(curr.id);

      const next = resolveNextFieldTarget(draftForm, curr, simAnswers);
      let targetId: string;
      if (next.kind === 'submit') {
        targetId = SUBMIT_NODE_ID;
      } else if (next.kind === 'field' && placedFields.some((pf) => pf.id === next.fieldId)) {
        targetId = next.fieldId;
      } else {
        targetId = placedFields[cursorIdx + 1]?.id ?? SUBMIT_NODE_ID;
      }

      const matchedOptEdge = edges.find(
        (e) => e.fromFieldId === curr.id && e.optionIndex !== undefined && e.toId === targetId
      );
      const matchedDefEdge = edges.find(
        (e) => e.fromFieldId === curr.id && e.optionIndex === undefined && e.toId === targetId
      );
      if (matchedOptEdge && simAnswers[curr.id] !== undefined) {
        simEdges.add(matchedOptEdge.id);
      } else if (matchedDefEdge) {
        simEdges.add(matchedDefEdge.id);
      }

      if (targetId === SUBMIT_NODE_ID) {
        simFields.add(SUBMIT_NODE_ID);
        break;
      }
      const nextIdx = placedFields.findIndex((f) => f.id === targetId);
      if (nextIdx === -1) break;
      cursorIdx = nextIdx;
    }

    return { reachableIds: reachable, simulatedFieldIds: simFields, simulatedEdgeIds: simEdges };
  }, [draftForm, placedFields, startFieldId, edges, simAnswers]);

  const unreachableFields = useMemo(
    () => placedFields.filter((f) => !reachableIds.has(f.id)),
    [placedFields, reachableIds]
  );

  const customBranchCount = useMemo(
    () => edges.filter((e) => e.kind === 'branch' || e.kind === 'default').length,
    [edges]
  );

  const clientToCanvasCoords = useCallback(
    (clientX: number, clientY: number): NodePosition => {
      const el = canvasViewportRef.current;
      if (!el) return { x: 100, y: 100 };
      const rect = el.getBoundingClientRect();
      return {
        x: Math.round((clientX - rect.left + el.scrollLeft - pan.x) / zoom),
        y: Math.round((clientY - rect.top + el.scrollTop - pan.y) / zoom),
      };
    },
    [pan.x, pan.y, zoom]
  );

  const findHoveredNodeId = useCallback(
    (canvasX: number, canvasY: number, excludeFieldId?: string): string | null => {
      for (const f of placedFields) {
        if (f.id === excludeFieldId) continue;
        const pos = nodePositions[f.id];
        if (!pos) continue;
        const h = getExactNodeHeight(f);
        if (
          canvasX >= pos.x - 18 &&
          canvasX <= pos.x + NODE_WIDTH + 18 &&
          canvasY >= pos.y - 18 &&
          canvasY <= pos.y + h + 18
        ) {
          return f.id;
        }
      }
      if (
        canvasX >= effectiveSubmitPos.x - 18 &&
        canvasX <= effectiveSubmitPos.x + SUBMIT_NODE_WIDTH + 18 &&
        canvasY >= effectiveSubmitPos.y - 18 &&
        canvasY <= effectiveSubmitPos.y + SUBMIT_NODE_HEIGHT + 18
      ) {
        return SUBMIT_NODE_ID;
      }
      return null;
    },
    [placedFields, nodePositions, effectiveSubmitPos]
  );

  // Direct inline field & section header editing helpers (updates local draftForm without touching Drive original)
  const updateFieldProps = useCallback(
    (fieldId: string, patch: Partial<FormField>) => {
      if (!draftForm) return;
      onUpdatePathways(
        {
          ...draftForm,
          fields: draftForm.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
        },
        effectiveSubmitPos
      );
    },
    [draftForm, effectiveSubmitPos, onUpdatePathways]
  );

  const updateSectionHeader = useCallback(
    (sectionIndex: number, newTitle: string) => {
      if (!draftForm) return;
      const exists = draftForm.sections.some((s) => s.index === sectionIndex);
      const nextSections = exists
        ? draftForm.sections.map((s) =>
            s.index === sectionIndex ? { ...s, title: newTitle } : s
          )
        : [
            ...draftForm.sections,
            { id: sectionIndex, index: sectionIndex, title: newTitle },
          ];
      onUpdatePathways({ ...draftForm, sections: nextSections }, effectiveSubmitPos);
    },
    [draftForm, effectiveSubmitPos, onUpdatePathways]
  );

  const handleAddSectionHeaderBlock = () => {
    if (!draftForm) return;
    const newId = `sec_hdr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const newField: FormField = {
      id: newId,
      entryId: newId,
      title: 'New Section Header',
      description: 'Section instructions or notes for students',
      type: 'section_text',
      required: false,
      sectionIndex: 0,
      inPathwayTree: true,
      nodePosition: {
        x: 64 + (placedFields.length % 3) * 340,
        y: 64 + Math.floor(placedFields.length / 3) * 200,
      },
    };
    onUpdatePathways(
      {
        ...draftForm,
        fields: [...draftForm.fields, newField],
      },
      effectiveSubmitPos
    );
    setSelectedFieldId(newId);
    setEditingNodeId(newId);
  };

  const handleImportItems = (
    importedFields: FormField[],
    options: {
      importedSections?: FormSection[];
      applySourceLayout: boolean;
      sendToBank: boolean;
    }
  ) => {
    if (!draftForm) return;
    if (
      importedFields.length === 0 &&
      (!options.importedSections || options.importedSections.length === 0)
    ) {
      return;
    }

    let nextSections = [...draftForm.sections];
    let adjustedFields = importedFields;

    if (
      options.applySourceLayout &&
      options.importedSections &&
      options.importedSections.length > 0
    ) {
      const baseIndex = nextSections.length;
      const indexMap = new Map<number, number>();
      const appendedSections = options.importedSections.map((sec, offset) => {
        const newIdx = baseIndex + offset;
        indexMap.set(sec.index, newIdx);
        return {
          ...sec,
          id: newIdx,
          index: newIdx,
        };
      });
      nextSections = [...nextSections, ...appendedSections];
      adjustedFields = importedFields.map((f) => ({
        ...f,
        sectionIndex: indexMap.get(f.sectionIndex) ?? 0,
      }));
    }

    if (!options.sendToBank) {
      const startCount = placedFields.length;
      adjustedFields = adjustedFields.map((f, idx) => ({
        ...f,
        inPathwayTree: true,
        nodePosition: {
          x: 64 + ((startCount + idx) % 3) * 340,
          y: 64 + Math.floor((startCount + idx) / 3) * 200,
        },
      }));
    }

    onUpdatePathways(
      {
        ...draftForm,
        sections: nextSections,
        fields: [...draftForm.fields, ...adjustedFields],
      },
      effectiveSubmitPos
    );
  };

  const applyEdgeTarget = useCallback(
    (sourceFieldId: string, optionIndex: number | undefined, targetId: string | null) => {
      if (!draftForm) return;
      if (targetId === sourceFieldId) return;

      const updatedFields = draftForm.fields.map((f) => {
        if (f.id !== sourceFieldId) return f;

        if (optionIndex === undefined) {
          return {
            ...f,
            defaultNextFieldId: targetId,
          };
        }

        const nextOptions = (f.options ?? []).map((o, oi) => {
          if (oi !== optionIndex) return o;
          let nextGoToSectionId = o.goToSectionId;
          let nextGoToSectionKey = o.goToSectionKey;
          if (targetId === SUBMIT_NODE_ID) {
            nextGoToSectionId = -2;
            nextGoToSectionKey = '__SUBMIT__';
          } else if (targetId === null) {
            nextGoToSectionId = null;
            nextGoToSectionKey = null;
          } else {
            const targetField = draftForm.fields.find((tf) => tf.id === targetId);
            const targetSec = targetField
              ? draftForm.sections.find((s) => s.index === targetField.sectionIndex)
              : undefined;
            if (targetSec && targetSec.sectionKey) {
              nextGoToSectionId = targetSec.id;
              nextGoToSectionKey = targetSec.sectionKey;
            } else {
              nextGoToSectionId = null;
              nextGoToSectionKey = null;
            }
          }
          return {
            ...o,
            goToFieldId: targetId,
            goToSectionId: nextGoToSectionId,
            goToSectionKey: nextGoToSectionKey,
          };
        });

        return {
          ...f,
          options: nextOptions,
        };
      });

      onUpdatePathways({ ...draftForm, fields: updatedFields }, effectiveSubmitPos);
    },
    [draftForm, effectiveSubmitPos, onUpdatePathways]
  );

  const handlePlaceFieldAt = useCallback(
    (fieldId: string, rawPos?: NodePosition) => {
      if (!draftForm) return;
      const existingPlacedCount = draftForm.fields.filter(
        (f) => isPathwayNodeField(f) && f.inPathwayTree !== false
      ).length;

      const dropPos = rawPos
        ? { x: Math.max(24, rawPos.x - NODE_WIDTH / 2), y: Math.max(24, rawPos.y - 40) }
        : {
            x: 56 + (existingPlacedCount % 4) * 350,
            y: 56 + Math.floor(existingPlacedCount / 4) * 230,
          };

      const updatedFields = draftForm.fields.map((f) =>
        f.id === fieldId ? { ...f, inPathwayTree: true, nodePosition: dropPos } : f
      );

      const nextStartId =
        existingPlacedCount === 0 || !draftForm.pathwayStartFieldId
          ? fieldId
          : draftForm.pathwayStartFieldId;

      onUpdatePathways(
        { ...draftForm, pathwayStartFieldId: nextStartId, fields: updatedFields },
        effectiveSubmitPos
      );
      setSelectedFieldId(fieldId);
    },
    [draftForm, effectiveSubmitPos, onUpdatePathways]
  );

  const handleRemoveNodeFromTree = useCallback(
    (fieldId: string) => {
      if (!draftForm) return;
      const updatedFields = draftForm.fields.map((f) => {
        if (f.id === fieldId) {
          return {
            ...f,
            inPathwayTree: false,
            defaultNextFieldId: null,
            options: f.options?.map((o) => ({
              ...o,
              goToFieldId: null,
              goToSectionId: null,
              goToSectionKey: null,
            })),
          };
        }
        return {
          ...f,
          defaultNextFieldId: f.defaultNextFieldId === fieldId ? null : f.defaultNextFieldId,
          options: f.options?.map((o) =>
            o.goToFieldId === fieldId
              ? { ...o, goToFieldId: null, goToSectionId: null, goToSectionKey: null }
              : o
          ),
        };
      });

      const remainingPlaced = updatedFields.filter(
        (f) => isPathwayNodeField(f) && f.inPathwayTree !== false
      );
      const nextStartId =
        draftForm.pathwayStartFieldId === fieldId
          ? remainingPlaced[0]?.id
          : draftForm.pathwayStartFieldId;

      if (editingNodeId === fieldId) setEditingNodeId(null);

      onUpdatePathways(
        { ...draftForm, pathwayStartFieldId: nextStartId, fields: updatedFields },
        effectiveSubmitPos
      );
    },
    [draftForm, editingNodeId, effectiveSubmitPos, onUpdatePathways]
  );

  const handleSetAsStart = (fieldId: string) => {
    if (!draftForm) return;
    onUpdatePathways({ ...draftForm, pathwayStartFieldId: fieldId }, effectiveSubmitPos);
  };

  const handleResetAndPlanBlank = () => {
    if (!draftForm) return;
    const clearedFields = draftForm.fields.map((f) => ({
      ...f,
      inPathwayTree: isPathwayNodeField(f) ? false : f.inPathwayTree,
      defaultNextFieldId: null,
      nodePosition: undefined,
      options: f.options?.map((o) => ({
        ...o,
        goToFieldId: null,
        goToSectionId: null,
        goToSectionKey: null,
      })),
    }));
    onUpdatePathways(
      { ...draftForm, pathwayStartFieldId: undefined, fields: clearedFields },
      { x: 760, y: 180 }
    );
    setLinkingSource(null);
    setDragArrow(null);
    setSelectedEdgeId(null);
    setHighlightedPathId(null);
    setEditingNodeId(null);
    setPan({ x: 0, y: 0 });
    setZoom(0.92);
  };

  const handleResetLinks = () => {
    if (!draftForm) return;
    const clearedFields = draftForm.fields.map((f) => ({
      ...f,
      defaultNextFieldId: null,
      options: f.options?.map((o) => ({
        ...o,
        goToFieldId: null,
        goToSectionId: null,
        goToSectionKey: null,
      })),
    }));
    onUpdatePathways({ ...draftForm, fields: clearedFields }, effectiveSubmitPos);
    setLinkingSource(null);
    setSelectedEdgeId(null);
    setHighlightedPathId(null);
  };

  const handlePlaceAllAndArrange = () => {
    if (!draftForm) return;
    const allPlacedForm: ParsedForm = {
      ...draftForm,
      pathwayStartFieldId: draftForm.pathwayStartFieldId ?? allNodes[0]?.id,
      fields: draftForm.fields.map((f) =>
        isPathwayNodeField(f) ? { ...f, inPathwayTree: true } : f
      ),
    };
    const placedList = allPlacedForm.fields.filter(isPathwayNodeField);
    const layout = computeDagLayout(allPlacedForm, placedList);
    onUpdatePathways(
      {
        ...allPlacedForm,
        fields: allPlacedForm.fields.map((f) => ({
          ...f,
          nodePosition: layout.positions[f.id] ?? f.nodePosition,
        })),
      },
      layout.submitPos
    );
    setPan({ x: 0, y: 0 });
    setZoom(0.92);
  };

  const handleAutoArrange = () => {
    if (!draftForm) return;
    const layout = computeDagLayout(draftForm, placedFields);
    const updatedFields = draftForm.fields.map((f) => ({
      ...f,
      nodePosition: layout.positions[f.id] ?? f.nodePosition,
    }));
    onUpdatePathways({ ...draftForm, fields: updatedFields }, layout.submitPos);
    setPan({ x: 0, y: 0 });
    setZoom(0.92);
  };

  const beginArrowDrag = (
    e: React.PointerEvent,
    sourceFieldId: string,
    optionIndex: number | undefined,
    label: string,
    color: string
  ) => {
    e.stopPropagation();
    const pos = nodePositions[sourceFieldId];
    if (!pos) return;
    const f = placedFields.find((pf) => pf.id === sourceFieldId);
    if (!f) return;

    const startOffsetY =
      optionIndex !== undefined ? getOptionPortOffsetY(optionIndex) : getFooterPortOffsetY(f);

    // Start cleanly from the center-right edge of the output dot!
    const startX = pos.x + NODE_WIDTH + 6;
    const startY = pos.y + startOffsetY;
    const cursor = clientToCanvasCoords(e.clientX, e.clientY);

    setDragArrow({
      sourceFieldId,
      optionIndex,
      label,
      color,
      startX,
      startY,
      currentX: cursor.x,
      currentY: cursor.y,
      hoveredTargetId: findHoveredNodeId(cursor.x, cursor.y, sourceFieldId),
    });
  };

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dragArrow) {
        const cursor = clientToCanvasCoords(e.clientX, e.clientY);
        const hovered = findHoveredNodeId(cursor.x, cursor.y, dragArrow.sourceFieldId);
        setDragArrow((prev) =>
          prev
            ? {
                ...prev,
                currentX: cursor.x,
                currentY: cursor.y,
                hoveredTargetId: hovered,
              }
            : null
        );
        return;
      }

      const ds = dragNodeRef.current;
      if (!ds || !draftForm) return;
      const dx = (e.clientX - ds.startClientX) / (ds.kind === 'pan' ? 1 : zoom);
      const dy = (e.clientY - ds.startClientY) / (ds.kind === 'pan' ? 1 : zoom);

      if (ds.kind === 'pan') {
        setPan({ x: ds.origX + dx, y: ds.origY + dy });
        return;
      }

      if (ds.kind === 'submit') {
        const nextSubmit = {
          x: Math.max(24, Math.round(ds.origX + dx)),
          y: Math.max(24, Math.round(ds.origY + dy)),
        };
        onUpdatePathways(draftForm, nextSubmit);
        return;
      }

      if (ds.kind === 'node' && ds.nodeId) {
        const nextPos = {
          x: Math.max(24, Math.round(ds.origX + dx)),
          y: Math.max(24, Math.round(ds.origY + dy)),
        };
        const updatedFields = draftForm.fields.map((f) =>
          f.id === ds.nodeId ? { ...f, nodePosition: nextPos } : f
        );
        onUpdatePathways({ ...draftForm, fields: updatedFields }, effectiveSubmitPos);
      }
    },
    [clientToCanvasCoords, dragArrow, draftForm, effectiveSubmitPos, findHoveredNodeId, onUpdatePathways, zoom]
  );

  const handlePointerUp = useCallback(() => {
    if (dragArrow) {
      const dist = Math.hypot(
        dragArrow.currentX - dragArrow.startX,
        dragArrow.currentY - dragArrow.startY
      );
      if (dragArrow.hoveredTargetId) {
        applyEdgeTarget(dragArrow.sourceFieldId, dragArrow.optionIndex, dragArrow.hoveredTargetId);
        setLinkingSource(null);
      } else if (dist < 10) {
        setLinkingSource({
          fieldId: dragArrow.sourceFieldId,
          optionIndex: dragArrow.optionIndex,
          label: dragArrow.label,
          color: dragArrow.color,
        });
      } else {
        applyEdgeTarget(dragArrow.sourceFieldId, dragArrow.optionIndex, null);
      }
      setDragArrow(null);
    }
    dragNodeRef.current = null;
  }, [applyEdgeTarget, dragArrow]);

  if (!draftForm) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
        <h2 className="text-lg font-bold text-slate-900">Load a Google Form to design question pathways</h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-600">
          Pick a form from your Drive Library or paste a Google Form link to link questions and build multiple registration pathways.
        </p>
        <button
          type="button"
          onClick={onOpenDriveLibrary}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          Browse Drive & Load Form
        </button>
      </div>
    );
  }

  const selectedField =
    placedFields.find((f) => f.id === selectedFieldId) ??
    allNodes.find((f) => f.id === selectedFieldId) ??
    placedFields[0] ??
    allNodes[0] ??
    null;

  let canvasWidth = 1400;
  let canvasHeight = 760;
  Object.values(nodePositions).forEach((p) => {
    if (p.x + NODE_WIDTH + 220 > canvasWidth) canvasWidth = p.x + NODE_WIDTH + 220;
    if (p.y + 340 > canvasHeight) canvasHeight = p.y + 340;
  });
  if (effectiveSubmitPos.x + SUBMIT_NODE_WIDTH + 180 > canvasWidth) {
    canvasWidth = effectiveSubmitPos.x + SUBMIT_NODE_WIDTH + 180;
  }
  if (effectiveSubmitPos.y + 240 > canvasHeight) {
    canvasHeight = effectiveSubmitPos.y + 240;
  }

  const getNodeShortLabel = (fieldId: string): string => {
    if (fieldId === SUBMIT_NODE_ID) return 'Complete Registration';
    const node = allNodes.find((n) => n.id === fieldId);
    if (!node) return 'Step';
    if (node.type === 'section_text') return `Header · ${node.title}`;
    const qIdx = allNodes.filter(isQuestionField).findIndex((f) => f.id === fieldId);
    return `Q${qIdx + 1} · ${node.title}`;
  };

  const getNodeBadge = (field: FormField): string => {
    if (field.type === 'section_text') return 'Header';
    const qIdx = allNodes.filter(isQuestionField).findIndex((f) => f.id === field.id);
    return `Q${qIdx + 1}`;
  };

  const dragArrowEnd = (() => {
    if (!dragArrow) return null;
    if (!dragArrow.hoveredTargetId) {
      return { x2: dragArrow.currentX, y2: dragArrow.currentY };
    }
    if (dragArrow.hoveredTargetId === SUBMIT_NODE_ID) {
      return computeTargetAnchor(
        dragArrow.startX,
        dragArrow.startY,
        effectiveSubmitPos,
        SUBMIT_NODE_WIDTH,
        SUBMIT_NODE_HEIGHT,
        true
      );
    }
    const tPos = nodePositions[dragArrow.hoveredTargetId];
    const tf = placedFields.find((pf) => pf.id === dragArrow.hoveredTargetId);
    if (!tPos || !tf) return { x2: dragArrow.currentX, y2: dragArrow.currentY };
    return computeTargetAnchor(
      dragArrow.startX,
      dragArrow.startY,
      tPos,
      NODE_WIDTH,
      getExactNodeHeight(tf),
      false
    );
  })();

  const markerColors = Array.from(
    new Set([...PATH_PALETTE, '#94A3B8', '#334155', '#059669', '#1D4ED8'])
  );

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            {placedFields.length} of {allNodes.length} items on board · {customBranchCount} custom links · Saved locally (original Drive file untouched)
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
            Pathway Tree & Sequence Planner
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetAndPlanBlank}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Eraser className="h-3.5 w-3.5" />
            Reset & Plan Blank
          </button>

          {customBranchCount > 0 && (
            <button
              type="button"
              onClick={handleResetLinks}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Links
            </button>
          )}

          {unplacedCount > 0 ? (
            <button
              type="button"
              onClick={handlePlaceAllAndArrange}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Place All ({unplacedCount})
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAutoArrange}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Auto-Arrange Tree
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSimulator((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              showSimulator
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <GitBranch className="h-3.5 w-3.5" />
            {showSimulator ? 'Hide Tracer' : 'Trace Pathway'}
          </button>

          <button
            type="button"
            onClick={onLaunchKiosk}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            Test in Student Kiosk
          </button>
        </div>
      </div>

      {/* Color-Coded Path Trees Legend Strip */}
      {pathTrees.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700">Answer Path Trees:</span>
            {pathTrees.map((pt) => {
              const srcField = allNodes.find((n) => n.id === pt.sourceFieldId);
              const srcBadge = srcField ? getNodeBadge(srcField) : 'Q?';
              const targetField = allNodes.find((n) => n.id === pt.targetId);
              const targetBadge =
                pt.targetId === SUBMIT_NODE_ID
                  ? 'Submit'
                  : targetField
                    ? getNodeBadge(targetField)
                    : 'Next';
              const isHighlighted = highlightedPathId === pt.id;
              return (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => setHighlightedPathId((prev) => (prev === pt.id ? null : pt.id))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isHighlighted
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: pt.color }}
                  />
                  <span>
                    {srcBadge}: "{pt.choiceLabel}" → {targetBadge}
                  </span>
                </button>
              );
            })}
          </div>
          {highlightedPathId && (
            <button
              type="button"
              onClick={() => setHighlightedPathId(null)}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Show all paths
            </button>
          )}
        </div>
      )}

      {/* Linking Mode Banner */}
      {linkingSource && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
          <div className="flex items-center gap-2 font-medium">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: linkingSource.color }}
            />
            <span>
              Click any destination node card (or <strong>Complete Registration</strong>) to link from{' '}
              <strong>{linkingSource.label}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLinkingSource(null)}
            className="rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
          >
            Cancel (Esc)
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        {/* Interactive Node Tree Canvas */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 text-xs text-slate-600">
            <span className="font-medium text-slate-700">
              Drag from right-side dots to left-side input dots to connect · Click the pencil icon on any node to edit text & headers directly
            </span>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.1).toFixed(2))))}
                aria-label="Zoom out"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="w-12 text-center font-mono text-xs tabular-nums text-slate-700">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.35, Number((z + 0.1).toFixed(2))))}
                aria-label="Zoom in"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPan({ x: 0, y: 0 });
                  setZoom(0.92);
                }}
                aria-label="Reset view"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <Maximize className="h-3 w-3" />
                Reset View
              </button>
            </div>
          </div>

          <div
            ref={canvasViewportRef}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (!isDragOverCanvas) setIsDragOverCanvas(true);
            }}
            onDragLeave={() => setIsDragOverCanvas(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOverCanvas(false);
              const droppedFieldId = e.dataTransfer.getData('text/formshift-field-id');
              if (droppedFieldId) {
                const coords = clientToCanvasCoords(e.clientX, e.clientY);
                handlePlaceFieldAt(droppedFieldId, coords);
              }
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onPointerDown={(e) => {
              if (
                e.target === e.currentTarget ||
                (e.target as HTMLElement).dataset.canvasBg === 'true'
              ) {
                setSelectedEdgeId(null);
                if (linkingSource) {
                  setLinkingSource(null);
                  return;
                }
                dragNodeRef.current = {
                  kind: 'pan',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                };
              }
            }}
            className={`relative h-[660px] w-full overflow-auto select-none transition-colors ${
              dragArrow
                ? 'cursor-crosshair'
                : isDragOverCanvas
                  ? 'ring-2 ring-inset ring-blue-500 bg-blue-50/30'
                  : 'cursor-grab active:cursor-grabbing'
            }`}
            style={{
              backgroundColor: isDragOverCanvas ? '#EFF6FF' : '#F8FAFC',
              backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {placedFields.length === 0 && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-8">
                <div className="max-w-sm rounded-2xl border border-dashed border-slate-300 bg-white/95 p-6 text-center shadow-xs">
                  <p className="text-sm font-bold text-slate-900">Your Pathway Board is Ready</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Drag questions or section headers from the <strong>Question Bank</strong> on the right onto this grid in the sequence you want, then connect them dot-to-dot.
                  </p>
                </div>
              </div>
            )}

            <div
              data-canvas-bg="true"
              className="relative origin-top-left"
              style={{
                width: `${canvasWidth}px`,
                height: `${canvasHeight}px`,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              {/* Straight-Line SVG Connector Layer (above card backgrounds, dots connect cleanly rim-to-rim) */}
              <svg
                width={canvasWidth}
                height={canvasHeight}
                className="pointer-events-none absolute inset-0 z-10"
              >
                <defs>
                  {markerColors.map((hex) => {
                    const safeKey = hex.replace('#', '');
                    return (
                      <marker
                        key={safeKey}
                        id={`straight-arrow-${safeKey}`}
                        viewBox="0 0 10 10"
                        refX="8.5"
                        refY="5"
                        markerWidth="6.5"
                        markerHeight="6.5"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill={hex} />
                      </marker>
                    );
                  })}
                </defs>

                {edges.map((edge) => {
                  const fromPos = nodePositions[edge.fromFieldId];
                  const isSubmitTarget = edge.toId === SUBMIT_NODE_ID;
                  const toPos = isSubmitTarget ? effectiveSubmitPos : nodePositions[edge.toId];
                  const targetField = isSubmitTarget
                    ? null
                    : placedFields.find((pf) => pf.id === edge.toId);
                  if (!fromPos || !toPos) return null;

                  // Start right from the center-right edge of the circular output dot!
                  const x1 = fromPos.x + NODE_WIDTH + 6;
                  const y1 = fromPos.y + edge.startOffsetY;
                  const { x2, y2 } = computeTargetAnchor(
                    x1,
                    y1,
                    toPos,
                    isSubmitTarget ? SUBMIT_NODE_WIDTH : NODE_WIDTH,
                    isSubmitTarget ? SUBMIT_NODE_HEIGHT : getExactNodeHeight(targetField!),
                    isSubmitTarget
                  );

                  const isSimulated = showSimulator && simulatedEdgeIds.has(edge.id);
                  const isPathHighlighted =
                    highlightedPathId !== null && edge.pathTagId === highlightedPathId;
                  const isSelectedEdge = selectedEdgeId === edge.id;
                  const isDimmed =
                    (showSimulator && !isSimulated) ||
                    (highlightedPathId !== null && !isPathHighlighted);

                  const strokeColor = isSimulated ? '#1D4ED8' : edge.color;
                  const safeHex = strokeColor.replace('#', '');
                  const strokeWidth =
                    isSimulated || isPathHighlighted || isSelectedEdge ? 3 : edge.kind === 'branch' ? 2.2 : 1.75;
                  const dashArray =
                    edge.kind === 'sequential' && !isSimulated && !isPathHighlighted
                      ? '5 4'
                      : undefined;

                  const midX = (x1 + x2) / 2;
                  const midY = (y1 + y2) / 2;

                  return (
                    <g key={edge.id} opacity={isDimmed ? 0.25 : 0.96}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="transparent"
                        strokeWidth={14}
                        className="pointer-events-auto cursor-pointer"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          setSelectedFieldId(edge.fromFieldId);
                        }}
                      />

                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={strokeColor}
                        strokeWidth={strokeWidth}
                        strokeDasharray={dashArray}
                        markerEnd={`url(#straight-arrow-${safeHex})`}
                      />

                      {/* Draggable arrowhead tip handle (Excel / Google Sheets style re-linking) */}
                      <circle
                        cx={x2}
                        cy={y2}
                        r={isSelectedEdge ? 6 : 4.5}
                        fill="#FFFFFF"
                        stroke={strokeColor}
                        strokeWidth={2}
                        className="pointer-events-auto cursor-grab"
                        onPointerDown={(ev) => {
                          const srcNode = allNodes.find((n) => n.id === edge.fromFieldId);
                          const srcLabel = srcNode ? getNodeBadge(srcNode) : 'Node';
                          beginArrowDrag(
                            ev,
                            edge.fromFieldId,
                            edge.optionIndex,
                            edge.label ? `${srcLabel} "${edge.label}"` : `${srcLabel} next step`,
                            strokeColor
                          );
                        }}
                      >
                        <title>Drag arrow tip to another node to re-link, or drop on empty board to disconnect</title>
                      </circle>

                      {edge.label && (
                        <g transform={`translate(${midX}, ${midY})`}>
                          <rect
                            x={-Math.min(72, Math.max(30, edge.label.length * 3.5 + 10))}
                            y={-10}
                            width={Math.min(144, Math.max(60, edge.label.length * 7 + 20))}
                            height={20}
                            rx={6}
                            fill="#FFFFFF"
                            stroke={strokeColor}
                            strokeWidth={1.2}
                          />
                          <text
                            x={0}
                            y={3.5}
                            textAnchor="middle"
                            fontSize={10}
                            fontWeight={600}
                            fill={strokeColor === '#94A3B8' ? '#475569' : strokeColor}
                          >
                            {edge.label.length > 18 ? `${edge.label.slice(0, 17)}…` : edge.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Live Rubber-Band Straight Arrow While Dragging */}
                {dragArrow && dragArrowEnd && (
                  <g>
                    <line
                      x1={dragArrow.startX}
                      y1={dragArrow.startY}
                      x2={dragArrowEnd.x2}
                      y2={dragArrowEnd.y2}
                      stroke={dragArrow.color}
                      strokeWidth={2.5}
                      strokeDasharray="6 3"
                      markerEnd={`url(#straight-arrow-${dragArrow.color.replace('#', '')})`}
                    />
                    <circle
                      cx={dragArrow.startX}
                      cy={dragArrow.startY}
                      r={5}
                      fill={dragArrow.color}
                    />
                  </g>
                )}
              </svg>

              {/* Placed Node Cards */}
              {placedFields.map((field) => {
                const badgeText = getNodeBadge(field);
                const placedIdx = placedFields.findIndex((pf) => pf.id === field.id);
                const pos = nodePositions[field.id] ?? { x: 64, y: 64 };
                const isStart = startFieldId === field.id;
                const isSelected = selectedFieldId === field.id;
                const isEditing = editingNodeId === field.id;
                const isReachable = reachableIds.has(field.id);
                const isSimulated = showSimulator && simulatedFieldIds.has(field.id);
                const isHoveredTarget = dragArrow?.hoveredTargetId === field.id;
                const isClickLinkTarget = Boolean(
                  linkingSource && linkingSource.fieldId !== field.id
                );
                const isBranchable =
                  field.type === 'multiple_choice' || field.type === 'dropdown';
                const isSectionText = field.type === 'section_text';
                const sectionTitle = getSectionTitle(field.sectionIndex);

                const belongingPaths = nodePathColors.get(field.id) ?? [];
                const uniquePathColor =
                  belongingPaths.length === 1 ? belongingPaths[0].color : undefined;
                const isPartOfHighlightedPath =
                  highlightedPathId !== null &&
                  (belongingPaths.some((p) => p.pathId === highlightedPathId) ||
                    pathTrees.some(
                      (pt) => pt.id === highlightedPathId && pt.sourceFieldId === field.id
                    ));

                const defaultNextLabel =
                  field.defaultNextFieldId === SUBMIT_NODE_ID
                    ? 'Submit'
                    : field.defaultNextFieldId
                      ? (() => {
                          const targetNode = allNodes.find((n) => n.id === field.defaultNextFieldId);
                          return targetNode ? getNodeBadge(targetNode) : 'Custom';
                        })()
                      : placedIdx + 1 < placedFields.length
                        ? `${getNodeBadge(placedFields[placedIdx + 1])} (Auto)`
                        : 'Submit';

                return (
                  <div
                    key={field.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (linkingSource && linkingSource.fieldId !== field.id) {
                        applyEdgeTarget(
                          linkingSource.fieldId,
                          linkingSource.optionIndex,
                          field.id
                        );
                        setLinkingSource(null);
                        return;
                      }
                      setSelectedFieldId(field.id);
                    }}
                    className={`absolute rounded-xl border bg-white transition-shadow ${
                      isEditing ? 'z-30 shadow-lg ring-2 ring-blue-600/30 border-blue-600' : 'z-20'
                    } ${
                      isHoveredTarget || isClickLinkTarget
                        ? 'border-blue-600 ring-4 ring-blue-500/25 cursor-pointer shadow-md'
                        : isSimulated || isPartOfHighlightedPath
                          ? 'border-blue-600 ring-2 ring-blue-600/25 shadow-md'
                          : isSelected
                            ? 'border-slate-900 ring-2 ring-slate-900/10 shadow-sm'
                            : !isReachable
                              ? 'border-amber-400 bg-amber-50/20'
                              : 'border-slate-200 hover:border-slate-300 shadow-xs'
                    }`}
                    style={{
                      left: `${pos.x}px`,
                      top: `${pos.y}px`,
                      width: `${NODE_WIDTH}px`,
                      opacity: highlightedPathId && !isPartOfHighlightedPath ? 0.38 : 1,
                      borderTopColor: uniquePathColor ?? undefined,
                      borderTopWidth: uniquePathColor ? '3px' : undefined,
                    }}
                  >
                    {/* Always-Visible Left Input Anchor Dot (centered at INPUT_DOT_Y = 60px) */}
                    <div
                      className={`absolute -left-[6px] h-3 w-3 rounded-full border-2 bg-white transition-transform ${
                        isHoveredTarget
                          ? 'scale-125 border-blue-600 bg-blue-100'
                          : isClickLinkTarget
                            ? 'border-blue-500 bg-blue-50'
                            : 'border-slate-400'
                      }`}
                      style={{ top: `${INPUT_DOT_Y - 6}px` }}
                      title="Input connection anchor"
                    />

                    {/* Fixed 28px Section Header Strip (always visible & directly editable!) */}
                    <div
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setSelectedFieldId(field.id);
                        setEditingNodeId(field.id);
                      }}
                      className={`flex h-[28px] items-center justify-between gap-2 rounded-t-[11px] border-b border-slate-100 px-3 text-[10px] font-semibold ${
                        isSectionText
                          ? 'bg-indigo-50/80 text-indigo-800'
                          : 'bg-slate-50 text-slate-600'
                      }`}
                    >
                      {isEditing ? (
                        <input
                          type="text"
                          value={sectionTitle}
                          onChange={(e) => updateSectionHeader(field.sectionIndex, e.target.value)}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          placeholder="Section header..."
                          className="w-full rounded border border-blue-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-900 outline-none"
                        />
                      ) : (
                        <>
                          <span className="truncate">
                            Sec {field.sectionIndex + 1} · {sectionTitle}
                          </span>
                          <span className="font-mono text-[9px] uppercase tracking-wider text-slate-400 shrink-0">
                            {isSectionText ? 'Banner' : 'Step'}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Fixed 64px Node Title Header */}
                    <div
                      onPointerDown={(e) => {
                        if (linkingSource || dragArrow || isEditing) return;
                        e.stopPropagation();
                        setSelectedFieldId(field.id);
                        dragNodeRef.current = {
                          kind: 'node',
                          nodeId: field.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origX: pos.x,
                          origY: pos.y,
                        };
                      }}
                      className={`h-[64px] border-b border-slate-100 px-3.5 py-2 flex flex-col justify-between ${
                        isEditing ? '' : 'cursor-move'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-semibold text-slate-800 tabular-nums">
                            {badgeText}
                          </span>
                          {isStart && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-slate-900 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                              <Flag className="h-2.5 w-2.5" />
                              Start
                            </span>
                          )}
                          {belongingPaths.length > 0 && (
                            <span className="inline-flex items-center gap-1">
                              {belongingPaths.map((bp) => (
                                <span
                                  key={bp.pathId}
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: bp.color }}
                                />
                              ))}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!isReachable ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700 mr-1">
                              <AlertTriangle className="h-3 w-3" />
                              Unlinked
                            </span>
                          ) : (
                            <span className="capitalize text-[10px] mr-0.5">
                              {isSectionText ? 'Header' : field.type.replace('_', ' ')}
                            </span>
                          )}
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedFieldId(field.id);
                              setEditingNodeId(isEditing ? null : field.id);
                            }}
                            title={isEditing ? 'Done editing' : 'Edit question & header directly'}
                            className={`rounded p-1 transition-colors ${
                              isEditing
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:bg-slate-100 hover:text-blue-600'
                            }`}
                          >
                            {isEditing ? <Check className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                          </button>
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveNodeFromTree(field.id);
                            }}
                            title="Return to Question Bank"
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <input
                          type="text"
                          value={field.title}
                          onChange={(e) => updateFieldProps(field.id, { title: e.target.value })}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          placeholder={isSectionText ? 'Section title...' : 'Question text...'}
                          className="w-full rounded border border-blue-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-900 outline-none"
                        />
                      ) : (
                        <p
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setSelectedFieldId(field.id);
                            setEditingNodeId(field.id);
                          }}
                          className="truncate text-xs font-semibold text-slate-900"
                          title={field.title}
                        >
                          {field.title}
                        </p>
                      )}
                    </div>

                    {/* Choice Branch Ports (Fixed 32px each) */}
                    {isBranchable && field.options && (
                      <div className="divide-y divide-slate-100">
                        {field.options.map((opt, oi) => {
                          const targetId = getEffectiveOptionTargetId(
                            draftForm,
                            field,
                            oi,
                            placedFields
                          );
                          const pathId = `${field.id}__opt_${oi}`;
                          const optColor =
                            optionColorMap.get(pathId) ??
                            PATH_PALETTE[oi % PATH_PALETTE.length];
                          const isThisLinking =
                            linkingSource?.fieldId === field.id &&
                            linkingSource.optionIndex === oi;

                          const targetNode = targetId && targetId !== SUBMIT_NODE_ID
                            ? allNodes.find((n) => n.id === targetId)
                            : undefined;
                          const targetText =
                            targetId === SUBMIT_NODE_ID
                              ? 'Submit'
                              : targetNode
                                ? getNodeBadge(targetNode)
                                : 'Default';

                          return (
                            <div
                              key={`${field.id}_opt_${oi}`}
                              className="relative flex h-[32px] items-center justify-between gap-2 px-3 text-[11px]"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: targetId ? optColor : '#CBD5E1',
                                  }}
                                />
                                {isEditing && !opt.isOther ? (
                                  <input
                                    type="text"
                                    value={opt.label}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      const nextOpts = (field.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, label: e.target.value } : o
                                      );
                                      updateFieldProps(field.id, { options: nextOpts });
                                    }}
                                    className="w-full rounded border border-slate-300 px-1.5 py-0.5 text-[11px] text-slate-900 outline-none focus:border-blue-600"
                                  />
                                ) : (
                                  <span className="truncate text-slate-700">
                                    {opt.isOther ? 'Other' : opt.label}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 pr-2">
                                <span
                                  className="font-mono text-[10px] font-semibold"
                                  style={{ color: targetId ? optColor : '#94A3B8' }}
                                >
                                  {targetText}
                                </span>
                                {/* Right-Edge Output Connector Dot centered strictly at -right-[6px] */}
                                <button
                                  type="button"
                                  onPointerDown={(e) =>
                                    beginArrowDrag(
                                      e,
                                      field.id,
                                      oi,
                                      `${badgeText} → "${opt.isOther ? 'Other' : opt.label}"`,
                                      optColor
                                    )
                                  }
                                  title="Drag from dot to any target node to draw a straight link"
                                  className={`absolute -right-[6px] top-1/2 -translate-y-1/2 h-3 w-3 rounded-full border-2 transition-transform hover:scale-125 cursor-crosshair ${
                                    isThisLinking ? 'scale-125 ring-2 ring-blue-300' : ''
                                  }`}
                                  style={{
                                    borderColor: targetId ? optColor : '#64748B',
                                    backgroundColor: targetId ? optColor : '#FFFFFF',
                                  }}
                                >
                                  <span className="sr-only">Link {opt.label}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Fixed 34px Footer Port Row */}
                    <div className="relative flex h-[34px] items-center justify-between gap-2 rounded-b-[11px] border-t border-slate-100 bg-slate-50/70 px-3 text-[11px]">
                      <span className="text-slate-500">
                        {isBranchable ? 'Otherwise:' : 'Next step:'}
                      </span>
                      <div className="flex items-center gap-1.5 pr-2">
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            field.defaultNextFieldId ? 'text-slate-900' : 'text-slate-500'
                          }`}
                        >
                          {defaultNextLabel}
                        </span>
                        {/* Right-Edge Output Connector Dot centered strictly at -right-[6px] */}
                        <button
                          type="button"
                          onPointerDown={(e) =>
                            beginArrowDrag(
                              e,
                              field.id,
                              undefined,
                              `${badgeText} default next step`,
                              uniquePathColor ?? '#2563EB'
                            )
                          }
                          title="Drag from dot to connect next step"
                          className={`absolute -right-[6px] top-1/2 -translate-y-1/2 h-3 w-3 rounded-full border-2 transition-transform hover:scale-125 cursor-crosshair ${
                            linkingSource?.fieldId === field.id &&
                            linkingSource.optionIndex === undefined
                              ? 'scale-125 border-blue-600 bg-blue-600'
                              : field.defaultNextFieldId
                                ? 'border-slate-900 bg-slate-900'
                                : 'border-slate-400 bg-white'
                          }`}
                        >
                          <span className="sr-only">Link default next step</span>
                        </button>
                      </div>
                    </div>

                    {/* Inline Details Drawer when Editing Node Directly */}
                    {isEditing && (
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        className="border-t border-blue-100 bg-blue-50/40 p-3 space-y-2 rounded-b-[11px] text-[11px]"
                      >
                        <div>
                          <label className="block font-semibold text-slate-700">
                            Description / Help text
                          </label>
                          <input
                            type="text"
                            value={field.description ?? ''}
                            onChange={(e) =>
                              updateFieldProps(field.id, { description: e.target.value })
                            }
                            placeholder="Optional instructions..."
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-600"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          {!isSectionText ? (
                            <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                              <input
                                type="checkbox"
                                checked={field.required}
                                onChange={(e) =>
                                  updateFieldProps(field.id, { required: e.target.checked })
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                              />
                              Required
                            </label>
                          ) : (
                            <span />
                          )}

                          {isBranchable && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpts: FormOption[] = [
                                  ...(field.options ?? []),
                                  { label: `Option ${(field.options?.length ?? 0) + 1}` },
                                ];
                                updateFieldProps(field.id, { options: nextOpts });
                              }}
                              className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                            >
                              <Plus className="h-3 w-3" />
                              Add Choice
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Terminal Complete Registration Node */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (linkingSource) {
                    applyEdgeTarget(
                      linkingSource.fieldId,
                      linkingSource.optionIndex,
                      SUBMIT_NODE_ID
                    );
                    setLinkingSource(null);
                  }
                }}
                onPointerDown={(e) => {
                  if (linkingSource || dragArrow) return;
                  e.stopPropagation();
                  dragNodeRef.current = {
                    kind: 'submit',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: effectiveSubmitPos.x,
                    origY: effectiveSubmitPos.y,
                  };
                }}
                className={`absolute z-20 rounded-xl border bg-white p-3.5 transition-shadow ${
                  dragArrow?.hoveredTargetId === SUBMIT_NODE_ID || linkingSource
                    ? 'border-emerald-600 ring-4 ring-emerald-500/25 cursor-pointer shadow-md'
                    : simulatedFieldIds.has(SUBMIT_NODE_ID)
                      ? 'border-emerald-600 ring-2 ring-emerald-500/25 shadow-md cursor-move'
                      : 'border-emerald-300 shadow-xs cursor-move'
                }`}
                style={{
                  left: `${effectiveSubmitPos.x}px`,
                  top: `${effectiveSubmitPos.y}px`,
                  width: `${SUBMIT_NODE_WIDTH}px`,
                  height: `${SUBMIT_NODE_HEIGHT}px`,
                }}
              >
                <div
                  className="absolute -left-[6px] h-3 w-3 rounded-full border-2 border-emerald-600 bg-white"
                  style={{ top: `${SUBMIT_INPUT_DOT_Y - 6}px` }}
                />
                <div className="flex items-center gap-2 text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span className="text-xs font-bold">Complete Registration</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  End of pathway · saves registration
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Sidebar: Question & Header Bank + Node Editor */}
        <aside className="space-y-4">
          {/* Draggable Question & Header Bank */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Questions & Headers</h3>
                <p className="text-[11px] text-slate-500">
                  Drag any item onto the canvas to plan sequence
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 shrink-0"
                >
                  <Download className="h-3 w-3" />
                  Import
                </button>
                <button
                  type="button"
                  onClick={handleAddSectionHeaderBlock}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-600 shrink-0"
                >
                  <Heading className="h-3 w-3" />
                  + Header
                </button>
              </div>
            </div>

            {allNodes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                Add questions in Customize Form or click + Header above.
              </p>
            ) : (
              <div className="max-h-[250px] space-y-1.5 overflow-y-auto pr-1">
                {allNodes.map((qf) => {
                  const isOnBoard = qf.inPathwayTree !== false;
                  const isStart = startFieldId === qf.id;
                  const badge = getNodeBadge(qf);

                  return (
                    <div
                      key={`bank_${qf.id}`}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/formshift-field-id', qf.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => {
                        if (isOnBoard) setSelectedFieldId(qf.id);
                      }}
                      className={`group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs transition-colors cursor-grab active:cursor-grabbing ${
                        isOnBoard
                          ? selectedFieldId === qf.id
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                          : 'border-dashed border-blue-300 bg-blue-50/40 hover:border-blue-500 hover:bg-blue-50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums shrink-0">
                          {badge}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{qf.title}</p>
                          <p className="text-[10px] text-slate-500">
                            {getSectionTitle(qf.sectionIndex)}
                            {isStart ? ' · Start' : isOnBoard ? ' · On board' : ' · Ready to drop'}
                          </p>
                        </div>
                      </div>

                      {!isOnBoard ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlaceFieldAt(qf.id);
                          }}
                          title="Add to board"
                          className="inline-flex items-center gap-0.5 rounded-md bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-700 shrink-0"
                        >
                          <Plus className="h-3 w-3" />
                          Place
                        </button>
                      ) : (
                        <span className="font-mono text-[10px] font-medium text-emerald-700 shrink-0">
                          Placed
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Direct Node & Header Editor + Answer Path Routing */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5">
            {selectedField ? (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-semibold text-blue-600 tabular-nums">
                      {getNodeBadge(selectedField)}
                      {startFieldId === selectedField.id ? ' · Sequence Start' : ''}
                    </p>
                    <h3 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                      Edit Node & Pathways
                    </h3>
                  </div>

                  {selectedField.inPathwayTree !== false && startFieldId !== selectedField.id && (
                    <button
                      type="button"
                      onClick={() => handleSetAsStart(selectedField.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-slate-900 hover:text-slate-900 shrink-0"
                    >
                      <Flag className="h-3 w-3" />
                      Set Start
                    </button>
                  )}
                </div>

                {/* Direct Question & Section Header Editors */}
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Section Header
                    </label>
                    <input
                      type="text"
                      value={getSectionTitle(selectedField.sectionIndex)}
                      onChange={(e) =>
                        updateSectionHeader(selectedField.sectionIndex, e.target.value)
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {selectedField.type === 'section_text' ? 'Header Title' : 'Question Text'}
                    </label>
                    <input
                      type="text"
                      value={selectedField.title}
                      onChange={(e) =>
                        updateFieldProps(selectedField.id, { title: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Help Text / Description
                    </label>
                    <textarea
                      rows={2}
                      value={selectedField.description ?? ''}
                      onChange={(e) =>
                        updateFieldProps(selectedField.id, { description: e.target.value })
                      }
                      placeholder="Optional note for students..."
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>

                  {selectedField.type !== 'section_text' && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={selectedField.required}
                        onChange={(e) =>
                          updateFieldProps(selectedField.id, { required: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                      />
                      Required response
                    </label>
                  )}
                </div>

                {/* Default / Fallback Next Step */}
                <div className="border-t border-slate-100 pt-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-800">
                      {selectedField.type === 'multiple_choice' ||
                      selectedField.type === 'dropdown'
                        ? 'Default Next Step'
                        : 'Next Step'}
                    </label>
                    {selectedField.defaultNextFieldId && (
                      <button
                        type="button"
                        onClick={() => applyEdgeTarget(selectedField.id, undefined, null)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-rose-600"
                      >
                        <Unlink className="h-3 w-3" />
                        Reset
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedField.defaultNextFieldId ?? ''}
                    onChange={(e) =>
                      applyEdgeTarget(selectedField.id, undefined, e.target.value || null)
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-600 focus:bg-white"
                  >
                    <option value="">Follow board order</option>
                    {placedFields.map((qf) =>
                      qf.id === selectedField.id ? null : (
                        <option key={qf.id} value={qf.id}>
                          {getNodeBadge(qf)}: {qf.title}
                        </option>
                      )
                    )}
                    <option value={SUBMIT_NODE_ID}>Complete Registration (Submit)</option>
                  </select>
                </div>

                {/* Choice-Based Multi-Pathway Color Routing & Option Editing */}
                {(selectedField.type === 'multiple_choice' ||
                  selectedField.type === 'dropdown') &&
                  selectedField.options && (
                    <div className="space-y-2.5 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-800">
                          Answer Path Trees (Color-Coded)
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpts: FormOption[] = [
                              ...(selectedField.options ?? []),
                              { label: `Option ${(selectedField.options?.length ?? 0) + 1}` },
                            ];
                            updateFieldProps(selectedField.id, { options: nextOpts });
                          }}
                          className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 hover:underline"
                        >
                          <Plus className="h-3 w-3" />
                          Add Choice
                        </button>
                      </div>

                      <div className="max-h-[240px] space-y-2 overflow-y-auto pr-1">
                        {selectedField.options.map((opt, oi) => {
                          const effectiveTarget =
                            getEffectiveOptionTargetId(
                              draftForm,
                              selectedField,
                              oi,
                              placedFields
                            ) ?? '';
                          const pathId = `${selectedField.id}__opt_${oi}`;
                          const optColor =
                            optionColorMap.get(pathId) ??
                            PATH_PALETTE[oi % PATH_PALETTE.length];

                          return (
                            <div
                              key={`${selectedField.id}_insp_${oi}`}
                              className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: optColor }}
                                />
                                {opt.isOther ? (
                                  <span className="flex-1 text-xs font-semibold text-slate-700">
                                    Other (free text)
                                  </span>
                                ) : (
                                  <input
                                    type="text"
                                    value={opt.label}
                                    onChange={(e) => {
                                      const nextOpts = (selectedField.options ?? []).map((o, idx) =>
                                        idx === oi ? { ...o, label: e.target.value } : o
                                      );
                                      updateFieldProps(selectedField.id, { options: nextOpts });
                                    }}
                                    className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLinkingSource({
                                      fieldId: selectedField.id,
                                      optionIndex: oi,
                                      label: `"${opt.isOther ? 'Other' : opt.label}"`,
                                      color: optColor,
                                    })
                                  }
                                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-blue-600 hover:underline shrink-0"
                                >
                                  <Link2 className="h-3 w-3" />
                                  Link
                                </button>
                                {(selectedField.options?.length ?? 0) > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextOpts = (selectedField.options ?? []).filter(
                                        (_, idx) => idx !== oi
                                      );
                                      updateFieldProps(selectedField.id, { options: nextOpts });
                                    }}
                                    aria-label="Remove choice"
                                    className="rounded p-0.5 text-slate-400 hover:text-rose-600 shrink-0"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                              <select
                                value={effectiveTarget}
                                onChange={(e) =>
                                  applyEdgeTarget(selectedField.id, oi, e.target.value || null)
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-600"
                              >
                                <option value="">Use default next step</option>
                                {placedFields.map((qf) =>
                                  qf.id === selectedField.id ? null : (
                                    <option key={qf.id} value={qf.id}>
                                      {getNodeBadge(qf)}: {qf.title}
                                    </option>
                                  )
                                )}
                                <option value={SUBMIT_NODE_ID}>Complete Registration (Submit)</option>
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {unreachableFields.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-semibold">Unlinked nodes on board</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed">
                      Not reachable from Start:{' '}
                      {unreachableFields.map((uf) => getNodeBadge(uf)).join(', ')}. Drag an arrow onto them to connect.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Select or place a question or section header on the board to configure it.
              </p>
            )}
          </div>

          {/* Interactive Pathway Tracer */}
          {showSimulator && placedFields.length > 0 && (
            <div className="rounded-2xl border border-blue-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900">Pathway Tracer</h3>
                <button
                  type="button"
                  onClick={() => setSimAnswers({})}
                  className="text-[11px] font-medium text-blue-600 hover:underline"
                >
                  Clear choices
                </button>
              </div>
              <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                {placedFields
                  .filter(
                    (f) =>
                      (f.type === 'multiple_choice' || f.type === 'dropdown') &&
                      f.options?.length
                  )
                  .map((f) => {
                    const currentVal =
                      typeof simAnswers[f.id] === 'string' ? (simAnswers[f.id] as string) : '';

                    return (
                      <div key={`sim_${f.id}`}>
                        <label className="block truncate text-[11px] font-semibold text-slate-700">
                          {getNodeBadge(f)}: {f.title}
                        </label>
                        <select
                          value={currentVal}
                          onChange={(e) =>
                            setSimAnswers((prev) => ({
                              ...prev,
                              [f.id]: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-600"
                        >
                          <option value="">(Use default)</option>
                          {(f.options ?? []).map((o, oi) => (
                            <option key={oi} value={o.isOther ? '__other_option__' : o.label}>
                              {o.isOther ? 'Other' : o.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
              </div>

              <div className="border-t border-slate-100 pt-2">
                <p className="text-[11px] font-semibold text-slate-700">Simulated Sequence:</p>
                <p className="mt-1 text-[11px] leading-relaxed text-blue-700">
                  {Array.from(simulatedFieldIds).map(getNodeShortLabel).join(' → ')}
                </p>
              </div>
            </div>
          )}
        </aside>
      </div>

      <ImportFromFormModal
        isOpen={showImportModal}
        token={token}
        driveForms={driveForms}
        currentFormId={draftForm.formId}
        defaultSendToBank={true}
        onClose={() => setShowImportModal(false)}
        onImportItems={handleImportItems}
      />
    </div>
  );
};

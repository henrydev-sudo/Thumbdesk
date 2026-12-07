import { BLEND_LABELS, dropPatch, EFFECT_LABELS, groupMembers, groupPatch, isPixelLayer, leaveGroupPatch, stepPatch, ungroupPatch, provenanceLabel, provenanceTone, type DesignDocument, type DocumentPatch, type Layer, type ProvenanceContext } from '@thumbdesk/shared';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Brush,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerLeftDown,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderMinus,
  FolderPlus,
  GripVertical,
  Image as ImageIcon,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pencil,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { Fragment, useCallback, useState, type DragEvent, type MouseEvent } from 'react';
import type { Assets } from '@/canvas/assets';
import { cn } from '@/lib/cn';
import { Dot } from '@/components/ui/status';
import { TONE } from '@/components/provenance';
import { LayerMenu, type LayerMenuItem } from './layer-menu';
import { LayerThumb } from './layer-thumb';

function KindIcon({ layer }: { layer: Layer }) {
  const cls = 'h-3 w-3 shrink-0 text-text-3';
  if (layer.kind === 'text') return <Type className={cls} aria-hidden />;
  if (layer.kind === 'adjustment') return <SlidersHorizontal className={cls} aria-hidden />;
  if (layer.kind === 'shape') return <Shapes className={cls} aria-hidden />;
  if (layer.kind === 'paint') return <Brush className={cls} aria-hidden />;
  return <ImageIcon className={cls} aria-hidden />;
}

const ORDER_SUMMARY = { front: 'to the front', forward: 'forward', backward: 'backward', back: 'to the back' } as const;

function namesOf(layers: Layer[]): string {
  return layers.length === 1 ? (layers[0]?.name ?? '') : `${layers.length} layers`;
}

/** The name in the row; double-click (or Rename in the menu) turns it into a field. */
function RowName({ layer, isRenaming, onRename, onDone }: { layer: Layer; isRenaming: boolean; onRename: (name: string) => void; onDone: () => void }) {
  const [draft, setDraft] = useState(layer.name);
  if (!isRenaming) return <span className="truncate">{layer.name}</span>;
  const save = () => {
    const next = draft.trim().slice(0, 120);
    onDone();
    if (next !== '' && next !== layer.name) onRename(next);
  };
  return (
    <input
      autoFocus
      aria-label="Layer name"
      className="h-6 w-full min-w-0 rounded border border-border-strong bg-surface-2 px-1.5 text-sm"
      maxLength={120}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={save}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') onDone();
      }}
    />
  );
}

/**
 * The layer list, top layer first. Each row shows the layer itself as a small picture.
 * Drag a row (or a selection of rows) to a new place, right-click or use the "…" button
 * for every layer action, double-click a name to rename it.
 */
export function LayersPanel({
  document: doc,
  names,
  assets,
  selectedIds,
  onSelect,
  onSelectIds,
  onEdit,
  onDuplicate,
  onDelete,
  canDelete,
  isReadOnly,
  openEffectId,
  onOpenEffect,
  extraMenuItems,
}: {
  document: DesignDocument;
  names: ProvenanceContext;
  /** Pictures for the thumbnails; null while they load. */
  assets: Assets | null;
  selectedIds: string[];
  /** `isAdditive`: Shift, Ctrl or Cmd was held, so the layer joins or leaves the selection. */
  onSelect: (id: string, isAdditive: boolean) => void;
  /** Selects exactly these layers (a whole group). */
  onSelectIds: (ids: string[]) => void;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  onDuplicate: (layers: Layer[]) => void;
  onDelete: (layers: Layer[]) => void;
  canDelete: (layer: Layer) => boolean;
  isReadOnly: boolean;
  /** The effect open in Properties; its row here is marked. */
  openEffectId: string | null;
  /** Selects the layer alone and opens one of its effects in Properties. */
  onOpenEffect: (layerId: string, effectId: string) => void;
  /** More actions for one layer's menu, e.g. the AI photo edits of a photo. */
  extraMenuItems?: (layer: Layer) => LayerMenuItem[];
}) {
  const count = doc.layers.length;
  const [menu, setMenu] = useState<{ layerId: string; at: { x: number; y: number } } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [dragIds, setDragIds] = useState<string[] | null>(null);
  /** The gap the dragged rows would land in: 0 above the top row, `count` below the last. */
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [groupMenu, setGroupMenu] = useState<{ groupId: string; at: { x: number; y: number } } | null>(null);
  const closeGroupMenu = useCallback(() => setGroupMenu(null), []);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const groupName = (groupId: string) => doc.groups?.find((g) => g.id === groupId)?.name ?? 'Group';

  /** A row acts on the whole selection when it is part of it, otherwise on itself. */
  const targetsOf = (layer: Layer): Layer[] => (selectedIds.includes(layer.id) && selectedIds.length > 1 ? doc.layers.filter((l) => selectedIds.includes(l.id)) : [layer]);

  const reorder = (layers: Layer[], move: keyof typeof ORDER_SUMMARY) => {
    const patch = stepPatch(doc, layers.map((l) => l.id), move);
    if (patch) onEdit(patch, `Moved ${namesOf(layers)} ${ORDER_SUMMARY[move]}`);
  };

  const openMenu = (layer: Layer, at: { x: number; y: number }) => {
    if (!selectedIds.includes(layer.id)) onSelect(layer.id, false);
    setMenu({ layerId: layer.id, at });
  };

  const menuItems = (layer: Layer): LayerMenuItem[] => {
    const targets = selectedIds.includes(layer.id) ? targetsOf(layer) : [layer];
    const ids = targets.map((l) => l.id);
    const indexes = doc.layers.flatMap((l, i) => (ids.includes(l.id) ? [i] : []));
    const isTop = indexes[0] === 0 && indexes.every((n, i) => n === i);
    const isBottom = indexes.every((n, i) => n === count - indexes.length + i);
    const allHidden = targets.every((l) => !l.isVisible);
    const allLocked = targets.every((l) => l.isLocked);
    const deletable = targets.filter((l) => canDelete(l) && !l.isLocked);
    const many = targets.length > 1;
    return [
      { kind: 'item', label: 'Rename', icon: <Pencil className="h-3.5 w-3.5" />, shortcut: 'Double-click', isDisabled: isReadOnly || many || layer.isLocked, onSelect: () => setRenamingId(layer.id) },
      { kind: 'item', label: many ? `Duplicate ${targets.length} layers` : 'Duplicate', icon: <Copy className="h-3.5 w-3.5" />, shortcut: 'Ctrl+D', isDisabled: isReadOnly || targets.every((l) => l.isLocked || l.kind === 'group'), onSelect: () => onDuplicate(targets) },
      { kind: 'separator' },
      { kind: 'item', label: 'Bring to front', icon: <ArrowUpToLine className="h-3.5 w-3.5" />, shortcut: 'Shift+]', isDisabled: isReadOnly || isTop, onSelect: () => reorder(targets, 'front') },
      { kind: 'item', label: 'Bring forward', icon: <ChevronUp className="h-3.5 w-3.5" />, shortcut: ']', isDisabled: isReadOnly || indexes[0] === 0, onSelect: () => reorder(targets, 'forward') },
      { kind: 'item', label: 'Send backward', icon: <ChevronDown className="h-3.5 w-3.5" />, shortcut: '[', isDisabled: isReadOnly || indexes[indexes.length - 1] === count - 1, onSelect: () => reorder(targets, 'backward') },
      { kind: 'item', label: 'Send to back', icon: <ArrowDownToLine className="h-3.5 w-3.5" />, shortcut: 'Shift+[', isDisabled: isReadOnly || isBottom, onSelect: () => reorder(targets, 'back') },
      { kind: 'separator' },
      {
        kind: 'item',
        label: allHidden ? 'Show' : 'Hide',
        icon: allHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />,
        isDisabled: isReadOnly,
        onSelect: () => onEdit(targets.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes: { isVisible: allHidden } })), `${allHidden ? 'Showed' : 'Hid'} ${namesOf(targets)}`),
      },
      {
        kind: 'item',
        label: allLocked ? 'Unlock' : 'Lock',
        icon: allLocked ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />,
        isDisabled: isReadOnly,
        onSelect: () => onEdit(targets.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes: { isLocked: !allLocked } })), `${allLocked ? 'Unlocked' : 'Locked'} ${namesOf(targets)}`),
      },
      { kind: 'separator' },
      {
        kind: 'item',
        label: many ? `Group ${targets.length} layers` : 'Group with…',
        icon: <FolderPlus className="h-3.5 w-3.5" />,
        shortcut: 'Ctrl+G',
        isDisabled: isReadOnly || !many,
        onSelect: () => {
          const patch = groupPatch(doc, ids);
          if (patch) onEdit(patch, `Grouped ${namesOf(targets)}`);
        },
      },
      ...(targets.some((l) => l.groupId)
        ? [
            {
              kind: 'item' as const,
              label: 'Remove from group',
              icon: <FolderMinus className="h-3.5 w-3.5" />,
              isDisabled: isReadOnly,
              onSelect: () => {
                const patch = leaveGroupPatch(doc, ids);
                if (patch) onEdit(patch, `Took ${namesOf(targets)} out of the group`);
              },
            },
          ]
        : []),
      ...(!many && isPixelLayer(layer)
        ? [
            {
              kind: 'item' as const,
              label: 'isClipped' in layer && layer.isClipped ? 'Release clipping' : 'Clip to layer below',
              icon: <CornerLeftDown className="h-3.5 w-3.5" />,
              shortcut: 'Ctrl+Alt+G',
              isDisabled: isReadOnly || layer.isLocked,
              onSelect: () => {
                const on = !('isClipped' in layer && layer.isClipped);
                onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { isClipped: on } }], on ? `Clipped ${layer.name} to the layer below` : `Released ${layer.name} from the layer below`);
              },
            },
          ]
        : []),
      ...(!many && extraMenuItems ? extraMenuItems(layer) : []),
      { kind: 'separator' },
      { kind: 'item', label: many ? `Delete ${deletable.length} layers` : 'Delete', icon: <Trash2 className="h-3.5 w-3.5" />, shortcut: 'Del', isDanger: true, isDisabled: isReadOnly || deletable.length === 0, onSelect: () => onDelete(deletable) },
    ];
  };

  const groupMenuItems = (groupId: string): LayerMenuItem[] => {
    const members = groupMembers(doc, groupId);
    const allHidden = members.every((l) => !l.isVisible);
    const allLocked = members.every((l) => l.isLocked);
    const name = groupName(groupId);
    return [
      { kind: 'item', label: 'Select group', icon: <Folder className="h-3.5 w-3.5" />, onSelect: () => onSelectIds(members.map((l) => l.id)) },
      { kind: 'item', label: 'Rename', icon: <Pencil className="h-3.5 w-3.5" />, shortcut: 'Double-click', isDisabled: isReadOnly, onSelect: () => setRenamingGroupId(groupId) },
      { kind: 'separator' },
      {
        kind: 'item',
        label: allHidden ? 'Show group' : 'Hide group',
        icon: allHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />,
        isDisabled: isReadOnly,
        onSelect: () => onEdit(members.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes: { isVisible: allHidden } })), `${allHidden ? 'Showed' : 'Hid'} ${name}`),
      },
      {
        kind: 'item',
        label: allLocked ? 'Unlock group' : 'Lock group',
        icon: allLocked ? <LockOpen className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />,
        isDisabled: isReadOnly,
        onSelect: () => onEdit(members.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes: { isLocked: !allLocked } })), `${allLocked ? 'Unlocked' : 'Locked'} ${name}`),
      },
      { kind: 'separator' },
      { kind: 'item', label: 'Ungroup', icon: <FolderMinus className="h-3.5 w-3.5" />, shortcut: 'Ctrl+Shift+G', isDisabled: isReadOnly, onSelect: () => onEdit(ungroupPatch(doc, groupId), `Ungrouped ${name}`) },
    ];
  };

  const onGroupDragStart = (e: DragEvent<HTMLLIElement>, groupId: string) => {
    const ids = groupMembers(doc, groupId).map((l) => l.id);
    setDragIds(ids);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ids.join(','));
  };
  const onGroupDragOver = (e: DragEvent<HTMLLIElement>, first: number, last: number, isCollapsed: boolean) => {
    if (!dragIds) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const box = e.currentTarget.getBoundingClientRect();
    setDropSlot(e.clientY < box.top + box.height / 2 || !isCollapsed ? first : last + 1);
  };

  const onDragStart = (e: DragEvent<HTMLLIElement>, layer: Layer) => {
    const ids = targetsOf(layer).map((l) => l.id);
    setDragIds(ids);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ids.join(','));
  };
  const onDragOver = (e: DragEvent<HTMLLIElement>, index: number) => {
    if (!dragIds) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const box = e.currentTarget.getBoundingClientRect();
    setDropSlot(e.clientY < box.top + box.height / 2 ? index : index + 1);
  };
  const endDrag = () => {
    setDragIds(null);
    setDropSlot(null);
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    if (dragIds && dropSlot !== null) {
      const patch = dropPatch(doc, dragIds, dropSlot);
      const moved = doc.layers.filter((l) => dragIds.includes(l.id));
      if (patch) onEdit(patch, `Moved ${namesOf(moved)} by dragging`);
    }
    endDrag();
  };

  const menuLayer = menu ? doc.layers.find((l) => l.id === menu.layerId) : undefined;

  /** The header row above the layers of a group: open or fold, select, rename, hide, lock, menu. */
  const groupHeader = (groupId: string, first: number) => {
    const members = groupMembers(doc, groupId);
    let last = first;
    while (doc.layers[last + 1]?.groupId === groupId) last += 1;
    const isCollapsed = collapsed.includes(groupId);
    const allHidden = members.every((l) => !l.isVisible);
    const allLocked = members.every((l) => l.isLocked);
    const isSelected = members.length > 0 && members.every((l) => selectedIds.includes(l.id));
    const name = groupName(groupId);
    return (
      <li
        key={`group-${groupId}-${first}`}
        draggable={!isReadOnly && renamingGroupId !== groupId}
        onDragStart={(e) => onGroupDragStart(e, groupId)}
        onDragOver={(e) => onGroupDragOver(e, first, last, isCollapsed)}
        onDrop={onDrop}
        onDragEnd={endDrag}
        onContextMenu={(e: MouseEvent) => {
          e.preventDefault();
          setGroupMenu({ groupId, at: { x: e.clientX, y: e.clientY } });
        }}
        className={cn('group relative flex items-center gap-1 rounded px-0.5 py-1', isSelected ? 'bg-accent-soft' : 'hover:bg-surface-2', !isReadOnly && 'cursor-grab active:cursor-grabbing')}
      >
        {dropSlot === first && <span className="pointer-events-none absolute inset-x-0 -top-[2px] h-0.5 rounded bg-accent" aria-hidden />}
        <button
          type="button"
          aria-label={isCollapsed ? `Open ${name}` : `Fold ${name}`}
          aria-expanded={!isCollapsed}
          className="flex h-6 w-3 shrink-0 items-center justify-center text-text-2 hover:text-text"
          onClick={() => setCollapsed((now) => (now.includes(groupId) ? now.filter((g) => g !== groupId) : [...now, groupId]))}
        >
          {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
        </button>
        <button
          type="button"
          aria-label={allHidden ? `Show ${name}` : `Hide ${name}`}
          aria-pressed={allHidden}
          className="flex h-6 w-5 shrink-0 items-center justify-center rounded text-text-2 hover:text-text disabled:text-text-3"
          disabled={isReadOnly}
          onClick={() => onEdit(members.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes: { isVisible: allHidden } })), `${allHidden ? 'Showed' : 'Hid'} ${name}`)}
        >
          {allHidden ? <EyeOff className="h-3.5 w-3.5" aria-hidden /> : <Eye className="h-3.5 w-3.5" aria-hidden />}
        </button>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          onClick={() => onSelectIds(members.map((l) => l.id))}
          onDoubleClick={() => !isReadOnly && setRenamingGroupId(groupId)}
          aria-current={isSelected}
          title="Bấm để chọn cả nhóm, bấm đúp để đổi tên, kéo để dời cả nhóm, bấm chuột phải để bỏ nhóm."
        >
          <Folder className={cn('h-4 w-4 shrink-0 text-text-2', allHidden && 'opacity-40')} aria-hidden />
          <span className="min-w-0 flex-1">
            {renamingGroupId === groupId ? (
              <RowName
                layer={{ ...(members[0] as Layer), name }}
                isRenaming
                onRename={(next) => onEdit([{ op: 'updateGroup', groupId, name: next }], `Renamed ${name} to ${next}`)}
                onDone={() => setRenamingGroupId(null)}
              />
            ) : (
              <span className={cn('block truncate text-sm font-medium', allHidden && 'text-text-3')}>{name}</span>
            )}
            <span className="block text-[11px] text-text-2">{members.length} layers</span>
          </span>
        </button>
        <button
          type="button"
          aria-label={allLocked ? `Unlock ${name}` : `Lock ${name}`}
          aria-pressed={allLocked}
          className={cn('flex h-6 w-5 shrink-0 items-center justify-center rounded hover:text-text disabled:text-text-3', allLocked ? 'text-text-2' : 'text-text-3 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')}
          disabled={isReadOnly}
          onClick={() => onEdit(members.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes: { isLocked: !allLocked } })), `${allLocked ? 'Unlocked' : 'Locked'} ${name}`)}
        >
          {allLocked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}
        </button>
        <button
          type="button"
          aria-label={`More actions for ${name}`}
          aria-haspopup="menu"
          aria-expanded={groupMenu?.groupId === groupId}
          className="flex h-6 w-5 shrink-0 items-center justify-center rounded text-text-2 opacity-0 hover:text-text group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setGroupMenu({ groupId, at: { x: box.right - 200, y: box.bottom + 2 } });
          }}
        >
          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
        </button>
      </li>
    );
  };

  return (
    <>
      <ul className="space-y-0.5" aria-label="Layers" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropSlot(null)}>
        {doc.layers.map((layer, index) => {
          const isSelected = selectedIds.includes(layer.id);
          const isDragged = dragIds?.includes(layer.id) ?? false;
          const tone = provenanceTone(layer.provenance);
          const isRenaming = renamingId === layer.id;
          const effects = 'effects' in layer ? (layer.effects ?? []) : [];
          const startsGroup = Boolean(layer.groupId) && doc.layers[index - 1]?.groupId !== layer.groupId;
          const isFolded = Boolean(layer.groupId && collapsed.includes(layer.groupId));
          const isClipped = 'isClipped' in layer && Boolean(layer.isClipped);
          const blend = 'blendMode' in layer && layer.blendMode && layer.blendMode !== 'normal' ? BLEND_LABELS[layer.blendMode] : null;
          return (
            <Fragment key={layer.id}>
            {startsGroup && layer.groupId && groupHeader(layer.groupId, index)}
            {!isFolded && (
            <>
            <li
              draggable={!isReadOnly && !isRenaming}
              onDragStart={(e) => onDragStart(e, layer)}
              onDragOver={(e) => onDragOver(e, index)}
              onDrop={onDrop}
              onDragEnd={endDrag}
              onContextMenu={(e: MouseEvent) => {
                e.preventDefault();
                openMenu(layer, { x: e.clientX, y: e.clientY });
              }}
              className={cn(
                'group relative flex items-center gap-1 rounded px-0.5 py-1',
                layer.groupId && 'ml-3 border-l border-border pl-1',
                isSelected ? 'bg-accent-soft' : 'hover:bg-surface-2',
                isDragged && 'opacity-40',
                !isReadOnly && 'cursor-grab active:cursor-grabbing',
              )}
            >
              {dropSlot === index && !startsGroup && <span className="pointer-events-none absolute inset-x-0 -top-[2px] h-0.5 rounded bg-accent" aria-hidden />}
              {dropSlot === count && index === count - 1 && <span className="pointer-events-none absolute inset-x-0 -bottom-[2px] h-0.5 rounded bg-accent" aria-hidden />}
              <GripVertical className={cn('h-3.5 w-3 shrink-0 text-text-3', isReadOnly ? 'invisible' : 'opacity-0 group-hover:opacity-100')} aria-hidden />
              <button
                type="button"
                aria-label={layer.isVisible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                aria-pressed={!layer.isVisible}
                className="flex h-6 w-5 shrink-0 items-center justify-center rounded text-text-2 hover:text-text disabled:text-text-3"
                disabled={isReadOnly}
                onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { isVisible: !layer.isVisible } }], `${layer.isVisible ? 'Hid' : 'Showed'} ${layer.name}`)}
              >
                {layer.isVisible ? <Eye className="h-3.5 w-3.5" aria-hidden /> : <EyeOff className="h-3.5 w-3.5" aria-hidden />}
              </button>
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                onClick={(e) => onSelect(layer.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                onDoubleClick={() => !isReadOnly && !layer.isLocked && setRenamingId(layer.id)}
                aria-current={isSelected}
                title="Bấm để chọn, bấm đúp để đổi tên, kéo để đổi thứ tự, bấm chuột phải để xem mọi thao tác."
              >
                {isClipped && <CornerLeftDown className="h-3 w-3 shrink-0 text-text-2" aria-label="Clipped to the layer below" />}
                <span className={cn('relative', !layer.isVisible && 'opacity-40')}>
                  <LayerThumb layer={layer} assets={assets} />
                  <span className="absolute -bottom-1 -right-1 rounded-sm bg-surface p-px">
                    <KindIcon layer={layer} />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('flex items-center gap-1.5 text-sm', !layer.isVisible && 'text-text-3')}>
                    <RowName
                      key={isRenaming ? 'renaming' : 'name'}
                      layer={layer}
                      isRenaming={isRenaming}
                      onRename={(name) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { name } }], `Renamed ${layer.name} to ${name}`)}
                      onDone={() => setRenamingId(null)}
                    />
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] text-text-2">
                    <Dot tone={TONE[tone]} className="h-1.5 w-1.5" />
                    <span className="truncate">
                      {provenanceLabel(layer.provenance, names)}
                      {blend && ` · ${blend}`}
                    </span>
                  </span>
                </span>
              </button>
              <button
                type="button"
                aria-label={layer.isLocked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                aria-pressed={layer.isLocked}
                className={cn('flex h-6 w-5 shrink-0 items-center justify-center rounded hover:text-text disabled:text-text-3', layer.isLocked ? 'text-text-2' : 'text-text-3 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100', isSelected && 'opacity-100')}
                disabled={isReadOnly}
                onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { isLocked: !layer.isLocked } }], `${layer.isLocked ? 'Unlocked' : 'Locked'} ${layer.name}`)}
              >
                {layer.isLocked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <LockOpen className="h-3.5 w-3.5" aria-hidden />}
              </button>
              <button
                type="button"
                aria-label={`More actions for ${layer.name}`}
                aria-haspopup="menu"
                aria-expanded={menu?.layerId === layer.id}
                className={cn('flex h-6 w-5 shrink-0 items-center justify-center rounded text-text-2 hover:text-text', !isSelected && 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')}
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  openMenu(layer, { x: box.right - 200, y: box.bottom + 2 });
                }}
              >
                <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
            {effects.length > 0 && (
              <li className={cn(!layer.isVisible && 'opacity-50')}>
                <ul aria-label={`Effects of ${layer.name}`} className="ml-9 border-l border-border pl-1.5">
                  {effects.map((effect) => {
                    const label = EFFECT_LABELS[effect.kind];
                    const isOpen = effect.id === openEffectId;
                    const remaining = effects.filter((e) => e.id !== effect.id);
                    return (
                      <li key={effect.id} className={cn('group/fx flex items-center gap-1 rounded px-0.5', isOpen ? 'bg-accent-soft' : 'hover:bg-surface-2')}>
                        <button
                          type="button"
                          aria-label={effect.isVisible ? `Hide ${label.toLowerCase()} of ${layer.name}` : `Show ${label.toLowerCase()} of ${layer.name}`}
                          aria-pressed={!effect.isVisible}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-2 hover:text-text disabled:text-text-3"
                          disabled={isReadOnly || layer.isLocked}
                          onClick={() =>
                            onEdit(
                              [{ op: 'updateLayer', layerId: layer.id, changes: { effects: effects.map((e) => (e.id === effect.id ? { ...e, isVisible: !e.isVisible } : e)) } }],
                              `${effect.isVisible ? 'Hid' : 'Showed'} the ${label.toLowerCase()} of ${layer.name}`,
                            )
                          }
                        >
                          {effect.isVisible ? <Eye className="h-3 w-3" aria-hidden /> : <EyeOff className="h-3 w-3" aria-hidden />}
                        </button>
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left text-xs"
                          aria-current={isOpen}
                          onClick={() => onOpenEffect(layer.id, effect.id)}
                          title="Bấm để sửa hiệu ứng này ở Properties."
                        >
                          <Sparkles className="h-3 w-3 shrink-0 text-text-3" aria-hidden />
                          {'color' in effect ? <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-border-strong" style={{ background: effect.color }} aria-hidden /> : <span className="h-2.5 w-2.5 shrink-0" aria-hidden />}
                          <span className={cn('truncate', effect.isVisible ? 'text-text-2' : 'text-text-3')}>{label}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${label.toLowerCase()} of ${layer.name}`}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-3 opacity-0 hover:text-danger focus:opacity-100 group-hover/fx:opacity-100 disabled:hidden"
                          disabled={isReadOnly || layer.isLocked}
                          onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { effects: remaining } }], `Removed the ${label.toLowerCase()} of ${layer.name}`)}
                        >
                          <X className="h-3 w-3" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            )}
            </>
            )}
            </Fragment>
          );
        })}
      </ul>
      {menu && menuLayer && <LayerMenu at={menu.at} label={`Actions for ${menuLayer.name}`} items={menuItems(menuLayer)} onClose={closeMenu} />}
      {groupMenu && doc.groups?.some((g) => g.id === groupMenu.groupId) && <LayerMenu at={groupMenu.at} label={`Actions for ${groupName(groupMenu.groupId)}`} items={groupMenuItems(groupMenu.groupId)} onClose={closeGroupMenu} />}
    </>
  );
}

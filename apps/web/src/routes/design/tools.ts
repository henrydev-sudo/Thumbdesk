import { Brush, Crop, Eraser, ImagePlus, Lasso, Move, PenTool, Pipette, Shapes, SquareDashed, Type, WandSparkles, ZoomIn, type LucideIcon } from 'lucide-react';

export type ToolId = 'move' | 'select' | 'lasso' | 'crop' | 'brush' | 'eraser' | 'retouch' | 'pen' | 'shape' | 'text' | 'photo' | 'picker' | 'zoom';

/** `shortcut`: the key that picks the tool when no text field has the focus. */
export type Tool = { id: ToolId; label: string; hint: string; icon: LucideIcon; isReady: boolean; shortcut?: string };

/** Tools the user drags a line or a box with on the canvas. */
export const DRAWING_TOOLS: readonly ToolId[] = ['select', 'shape'];

/** Tools marked not ready are listed so the toolbar matches the spec; they come in a later phase (docs/06). */
export const TOOLS: Tool[] = [
  { id: 'move', label: 'Move', hint: 'Kéo để di chuyển layer đang chọn, layer tự bắt dính vào mép và đường giữa khung (giữ Ctrl để tắt). Phím mũi tên dịch 1 đơn vị, thêm Shift dịch 10. Kéo góc để đổi cỡ.', icon: Move, isReady: true, shortcut: 'v' },
  { id: 'select', label: 'Select area', hint: 'Kéo trên ảnh để khoanh một vùng, rồi bấm Adjust this area để chỉnh sáng và màu riêng vùng đó.', icon: SquareDashed, isReady: true, shortcut: 'm' },
  { id: 'lasso', label: 'Lasso', hint: 'Vẽ tự do quanh vật thể để chọn.', icon: Lasso, isReady: false },
  { id: 'crop', label: 'Crop', hint: 'Cắt khung, giữ tỉ lệ 16:9. Kéo khung rồi bấm Apply crop.', icon: Crop, isReady: true, shortcut: 'c' },
  { id: 'brush', label: 'Brush', hint: 'Vẽ tay lên layer.', icon: Brush, isReady: false },
  { id: 'eraser', label: 'Eraser', hint: 'Xoá một phần layer.', icon: Eraser, isReady: false },
  { id: 'retouch', label: 'Retouch', hint: 'Xoá vết, làm mịn, sửa chi tiết nhỏ.', icon: WandSparkles, isReady: false },
  { id: 'pen', label: 'Pen', hint: 'Vẽ đường nét chính xác để cắt hình.', icon: PenTool, isReady: false },
  { id: 'shape', label: 'Shape', hint: 'Chọn kiểu hình và màu, rồi kéo trên ảnh để vẽ. Giữ Shift để vẽ hình vuông, tròn đều hoặc mũi tên thẳng góc.', icon: Shapes, isReady: true, shortcut: 'u' },
  { id: 'text', label: 'Text', hint: 'Bấm Add text để thêm chữ mới, hoặc bấm vào chữ trên ảnh để sửa. Sửa nội dung, cỡ, màu, viền và bóng ở cột Layers.', icon: Type, isReady: true, shortcut: 't' },
  { id: 'photo', label: 'Photo', hint: 'Chọn một ảnh gốc của dự án để đặt lên thiết kế thành layer mới. Ảnh gốc được giữ nguyên.', icon: ImagePlus, isReady: true, shortcut: 'p' },
  { id: 'picker', label: 'Color picker', hint: 'Bấm vào ảnh để lấy màu. Chọn một layer chữ hoặc hình ở cột Layers để áp màu đó.', icon: Pipette, isReady: true, shortcut: 'i' },
  { id: 'zoom', label: 'Zoom', hint: 'Bấm để phóng to, giữ Alt và bấm để thu nhỏ.', icon: ZoomIn, isReady: true, shortcut: 'z' },
];

export function toolById(id: ToolId): Tool {
  return TOOLS.find((t) => t.id === id) ?? (TOOLS[0] as Tool);
}

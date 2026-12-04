import { Brush, Crop, Eraser, Lasso, Move, PenTool, Pipette, Shapes, SquareDashed, Type, WandSparkles, ZoomIn, type LucideIcon } from 'lucide-react';

export type ToolId = 'move' | 'select' | 'lasso' | 'crop' | 'brush' | 'eraser' | 'retouch' | 'pen' | 'shape' | 'text' | 'picker' | 'zoom';

export type Tool = { id: ToolId; label: string; hint: string; icon: LucideIcon; isReady: boolean };

/** Tools marked not ready are listed so the toolbar matches the spec; they come in a later phase (docs/06). */
export const TOOLS: Tool[] = [
  { id: 'move', label: 'Move', hint: 'Kéo để di chuyển layer đang chọn. Kéo góc để đổi cỡ, kéo tay nắm phía trên để xoay.', icon: Move, isReady: true },
  { id: 'select', label: 'Select area', hint: 'Khoanh một vùng để chỉnh riêng vùng đó.', icon: SquareDashed, isReady: false },
  { id: 'lasso', label: 'Lasso', hint: 'Vẽ tự do quanh vật thể để chọn.', icon: Lasso, isReady: false },
  { id: 'crop', label: 'Crop', hint: 'Cắt khung, giữ tỉ lệ 16:9. Kéo khung rồi bấm Apply crop.', icon: Crop, isReady: true },
  { id: 'brush', label: 'Brush', hint: 'Vẽ tay lên layer.', icon: Brush, isReady: false },
  { id: 'eraser', label: 'Eraser', hint: 'Xoá một phần layer.', icon: Eraser, isReady: false },
  { id: 'retouch', label: 'Retouch', hint: 'Xoá vết, làm mịn, sửa chi tiết nhỏ.', icon: WandSparkles, isReady: false },
  { id: 'pen', label: 'Pen', hint: 'Vẽ đường nét chính xác để cắt hình.', icon: PenTool, isReady: false },
  { id: 'shape', label: 'Shape', hint: 'Thêm mũi tên, khung, vòng tròn.', icon: Shapes, isReady: false },
  { id: 'text', label: 'Text', hint: 'Bấm vào chữ trên ảnh để sửa. Sửa nội dung, cỡ, màu, viền và bóng ở cột Layers.', icon: Type, isReady: true },
  { id: 'picker', label: 'Color picker', hint: 'Lấy màu từ ảnh.', icon: Pipette, isReady: false },
  { id: 'zoom', label: 'Zoom', hint: 'Bấm để phóng to, giữ Alt và bấm để thu nhỏ.', icon: ZoomIn, isReady: true },
];

export function toolById(id: ToolId): Tool {
  return TOOLS.find((t) => t.id === id) ?? (TOOLS[0] as Tool);
}

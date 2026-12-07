import { Brush, Crop, Eraser, ImagePlus, Lasso, Move, PenTool, Pipette, Shapes, SquareDashed, Type, WandSparkles, ZoomIn, type LucideIcon } from 'lucide-react';

export type ToolId = 'move' | 'select' | 'lasso' | 'crop' | 'brush' | 'eraser' | 'retouch' | 'pen' | 'shape' | 'text' | 'photo' | 'picker' | 'zoom';

/** `shortcut`: the key that picks the tool when no text field has the focus. */
export type Tool = { id: ToolId; label: string; hint: string; icon: LucideIcon; isReady: boolean; shortcut?: string };

/** Tools the user drags a line or a box with on the canvas. */
export const DRAWING_TOOLS: readonly ToolId[] = ['select', 'shape'];

/** Tools the user draws a freehand line with: the canvas reports every point of the line. */
export const STROKE_TOOLS: readonly ToolId[] = ['lasso', 'brush', 'eraser', 'retouch'];

/** The toolbar, top to bottom, as in the spec. */
export const TOOLS: Tool[] = [
  { id: 'move', label: 'Move', hint: 'Kéo để di chuyển layer đang chọn, layer tự bắt dính vào mép và đường giữa khung (giữ Ctrl để tắt). Phím mũi tên dịch 1 đơn vị, thêm Shift dịch 10. Kéo góc để đổi cỡ.', icon: Move, isReady: true, shortcut: 'v' },
  { id: 'select', label: 'Select area', hint: 'Kéo trên ảnh để khoanh một vùng, rồi bấm Adjust this area để chỉnh sáng và màu riêng vùng đó.', icon: SquareDashed, isReady: true, shortcut: 'm' },
  { id: 'lasso', label: 'Lasso', hint: 'Vẽ tự do quanh một vùng. Xong thì chọn giữ lại hoặc xoá phần bên trong của layer đang chọn, hoặc tạo hình từ đường vừa vẽ.', icon: Lasso, isReady: true, shortcut: 'l' },
  { id: 'crop', label: 'Crop', hint: 'Cắt khung, giữ tỉ lệ 16:9. Kéo khung rồi bấm Apply crop.', icon: Crop, isReady: true, shortcut: 'c' },
  { id: 'brush', label: 'Brush', hint: 'Chọn màu và cỡ cọ rồi vẽ lên ảnh. Nét vẽ vào layer Drawing đang chọn; chưa chọn thì tạo layer Drawing mới.', icon: Brush, isReady: true, shortcut: 'b' },
  { id: 'eraser', label: 'Eraser', hint: 'Chọn một layer ảnh, chữ, hình hoặc Drawing rồi kéo để xoá. Ảnh gốc được giữ nguyên, chữ vẫn sửa được, bạn khôi phục phần đã xoá ở cột Layers.', icon: Eraser, isReady: true, shortcut: 'e' },
  { id: 'retouch', label: 'Retouch', hint: 'Smooth: kéo qua chỗ cần làm mịn. Clone: giữ Alt (Option trên Mac) và bấm chỗ ảnh đẹp để lấy mẫu, rồi kéo qua vết xước, đốm hay chi tiết thừa để che bằng phần ảnh đó. Ảnh gốc được giữ nguyên.', icon: WandSparkles, isReady: true, shortcut: 'r' },
  { id: 'pen', label: 'Pen', hint: 'Bấm từng điểm để vẽ đoạn thẳng, bấm rồi kéo để vẽ đường cong qua điểm đó. Bấm lại điểm đầu hoặc nhấn Enter để khép, Backspace để bỏ điểm cuối. Dùng để cắt layer đang chọn hoặc tạo hình.', icon: PenTool, isReady: true, shortcut: 'n' },
  { id: 'shape', label: 'Shape', hint: 'Chọn kiểu hình và màu, rồi kéo trên ảnh để vẽ. Giữ Shift để vẽ hình vuông, tròn đều hoặc mũi tên thẳng góc. Mũi tên cong: kéo từ đầu tới đích, rồi kéo nút ở giữa để uốn. Elements có biểu tượng, emoji và nhãn dựng sẵn.', icon: Shapes, isReady: true, shortcut: 'u' },
  { id: 'text', label: 'Text', hint: 'Bấm Add text để thêm chữ mới, hoặc bấm vào chữ trên ảnh để sửa. Sửa nội dung, cỡ, màu, viền và bóng ở cột Layers.', icon: Type, isReady: true, shortcut: 't' },
  { id: 'photo', label: 'Add image', hint: 'Tải ảnh, mở PSD, dán link, hoặc chọn một ảnh gốc của dự án để đặt lên thiết kế thành layer mới. Ảnh gốc được giữ nguyên.', icon: ImagePlus, isReady: true, shortcut: 'p' },
  { id: 'picker', label: 'Color picker', hint: 'Bấm vào ảnh để lấy màu. Chọn một layer chữ hoặc hình ở cột Layers để áp màu đó.', icon: Pipette, isReady: true, shortcut: 'i' },
  { id: 'zoom', label: 'Zoom', hint: 'Bấm để phóng to, giữ Alt và bấm để thu nhỏ.', icon: ZoomIn, isReady: true, shortcut: 'z' },
];

export function toolById(id: ToolId): Tool {
  return TOOLS.find((t) => t.id === id) ?? (TOOLS[0] as Tool);
}

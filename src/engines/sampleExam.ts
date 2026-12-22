import type { FigureCrop, PageItem } from '../types';
import { cropFigureFromDataUrl } from './imageTools';

/**
 * Generates a realistic, high-resolution sample Grade 12 Vietnamese Math Exam page
 * with a function graph, 3D pyramid figure, nested fractions, MCQ, True/False, and table
 * so users can test all recognition, figure cropping, QA, slide & Word export features with 0 API keys.
 */
export async function buildSampleExamPage(): Promise<PageItem> {
  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // White paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Header
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px "Times New Roman", Georgia, serif';
  ctx.fillText('SỞ GD&ĐT TP. HỒ CHÍ MINH', 90, 95);
  ctx.fillText('ĐỀ KIỂM TRA ĐÁNH GIÁ ĐỊNH KỲ MÔN TOÁN 12', 520, 95);

  ctx.font = 'italic 22px "Times New Roman", Georgia, serif';
  ctx.fillText('Thời gian làm bài: 90 phút (Đề mẫu thử nghiệm cắt hình & xuất Word)', 520, 132);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(90, 152);
  ctx.lineTo(1150, 152);
  ctx.stroke();

  // Section I
  ctx.fillStyle = '#0f766e';
  ctx.font = 'bold 26px "Times New Roman", Georgia, serif';
  ctx.fillText('PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.', 90, 205);

  // Question 1
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 23px "Times New Roman", serif';
  ctx.fillText('Câu 1.', 90, 255);
  ctx.font = '23px "Times New Roman", serif';
  ctx.fillText('Cho hàm số y = f(x) có đồ thị như hình vẽ bên dưới. Giá trị cực đại của hàm số đã cho bằng:', 172, 255);

  ctx.fillText('A. 1.', 110, 300);
  ctx.fillText('B. 2.', 360, 300);
  ctx.fillText('C. 3.', 610, 300);
  // Underline C. to show marked answer
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(608, 306);
  ctx.lineTo(634, 306);
  ctx.stroke();
  ctx.fillText('D. -1.', 860, 300);

  // Figure 1: Coordinate graph (normalized around x: 0.25..0.72, y: 0.19..0.41)
  const gx = 420;
  const gy = 520;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.2;
  // Axes
  ctx.beginPath();
  ctx.moveTo(gx - 180, gy);
  ctx.lineTo(gx + 210, gy);
  ctx.moveTo(gx, gy + 150);
  ctx.lineTo(gx, gy - 170);
  ctx.stroke();
  // Arrows
  ctx.fillStyle = '#1e293b';
  ctx.font = 'italic 20px "Times New Roman", serif';
  ctx.fillText('x', gx + 216, gy + 6);
  ctx.fillText('y', gx + 10, gy - 165);
  ctx.fillText('O', gx - 24, gy + 24);
  ctx.fillText('3', gx - 22, gy - 110);
  ctx.fillText('-1', gx - 30, gy + 45);
  ctx.fillText('1', gx + 55, gy + 24);

  // Cubic curve
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let t = -1.65; t <= 1.85; t += 0.04) {
    const px = gx + t * 75;
    const val = t * t * t - 3 * t + 1;
    const py = gy - val * 38;
    if (t === -1.65) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Dashed guide lines
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(gx - 75, gy);
  ctx.lineTo(gx - 75, gy - 114);
  ctx.lineTo(gx, gy - 114);
  ctx.stroke();
  ctx.setLineDash([]);

  // Question 2
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 23px "Times New Roman", serif';
  ctx.fillText('Câu 2.', 90, 745);
  ctx.font = '23px "Times New Roman", serif';
  ctx.fillText('Tính tích phân I = ∫₀¹ (2x + 1) / (x² + x + 1) dx. Kết quả viết dưới dạng ln(a) với a bằng:', 172, 745);
  ctx.fillText('A. a = 2.          B. a = 3.          C. a = 4.          D. a = 5.', 110, 790);

  // Question 3 (3D Pyramid Figure)
  ctx.font = 'bold 23px "Times New Roman", serif';
  ctx.fillText('Câu 3.', 90, 855);
  ctx.font = '23px "Times New Roman", serif';
  ctx.fillText('Cho hình chóp S.ABCD có đáy ABCD là hình vuông cạnh a, SA ⊥ (ABCD) và SA = a√3.', 172, 855);
  ctx.fillText('Thể tích khối chóp S.ABCD bằng bao nhiêu?', 90, 892);

  // Draw Pyramid S.ABCD on right side
  const A = { x: 760, y: 1120 };
  const B = { x: 670, y: 1210 };
  const C = { x: 930, y: 1210 };
  const D = { x: 1020, y: 1120 };
  const S = { x: 760, y: 940 };

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.4;
  // Visible edges
  ctx.beginPath();
  ctx.moveTo(S.x, S.y); ctx.lineTo(B.x, B.y);
  ctx.moveTo(S.x, S.y); ctx.lineTo(C.x, C.y);
  ctx.moveTo(S.x, S.y); ctx.lineTo(D.x, D.y);
  ctx.moveTo(B.x, B.y); ctx.lineTo(C.x, C.y);
  ctx.lineTo(D.x, D.y);
  ctx.stroke();

  // Hidden edges
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.moveTo(S.x, S.y); ctx.lineTo(A.x, A.y);
  ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y);
  ctx.moveTo(A.x, A.y); ctx.lineTo(D.x, D.y);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = 'italic bold 21px "Times New Roman", serif';
  ctx.fillText('S', S.x - 10, S.y - 12);
  ctx.fillText('A', A.x - 24, A.y - 4);
  ctx.fillText('B', B.x - 22, B.y + 18);
  ctx.fillText('C', C.x + 8, C.y + 18);
  ctx.fillText('D', D.x + 8, D.y + 4);

  ctx.font = '23px "Times New Roman", serif';
  ctx.fillText('A. V = a³√3 / 3.', 110, 960);
  ctx.fillText('B. V = a³√3.', 110, 1005);
  ctx.fillText('C. V = a³√3 / 2.', 110, 1050);
  ctx.fillText('D. V = a³ / 3.', 110, 1095);

  // Section II: True / False
  ctx.fillStyle = '#0f766e';
  ctx.font = 'bold 26px "Times New Roman", serif';
  ctx.fillText('PHẦN II. Câu trắc nghiệm đúng sai.', 90, 1280);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 23px "Times New Roman", serif';
  ctx.fillText('Câu 4.', 90, 1330);
  ctx.font = '23px "Times New Roman", serif';
  ctx.fillText('Trong không gian Oxyz, cho mặt phẳng (P): 2x - y + 2z - 6 = 0 và điểm M(1; 2; -1).', 172, 1330);
  ctx.fillText('a) Vectơ pháp tuyến của mặt phẳng (P) là n = (2; -1; 2).', 110, 1375);
  ctx.fillText('b) Điểm M thuộc mặt phẳng (P).', 110, 1418);
  ctx.fillText('c) Khoảng cách từ điểm M đến mặt phẳng (P) bằng 8/3.', 110, 1461);
  ctx.fillText('d) Mặt cầu tâm M tiếp xúc với (P) có bán kính R = 3.', 110, 1504);

  // Section III: Short Answer
  ctx.fillStyle = '#0f766e';
  ctx.font = 'bold 26px "Times New Roman", serif';
  ctx.fillText('PHẦN III. Câu trắc nghiệm trả lời ngắn.', 90, 1575);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 23px "Times New Roman", serif';
  ctx.fillText('Câu 5.', 90, 1625);
  ctx.font = '23px "Times New Roman", serif';
  ctx.fillText('Một chất điểm chuyển động với vận tốc v(t) = 3t² + 2t (m/s). Quãng đường đi được từ t = 0 đến t = 2s là:', 172, 1625);

  const previewDataUrl = canvas.toDataURL('image/png');

  const fig1: FigureCrop = await cropFigureFromDataUrl(
    previewDataUrl,
    { x: 0.17, y: 0.19, w: 0.36, h: 0.21 },
    1,
    'HINH_1',
    'auto'
  );
  const fig2: FigureCrop = await cropFigureFromDataUrl(
    previewDataUrl,
    { x: 0.51, y: 0.52, w: 0.35, h: 0.19 },
    1,
    'HINH_2',
    'auto'
  );

  const extractedText = `[COLS2] <b>SỞ GD&ĐT TP. HỒ CHÍ MINH</b> ||| <b>ĐỀ KIỂM TRA ĐÁNH GIÁ ĐỊNH KỲ MÔN TOÁN 12</b>
[CENTER] <i>Thời gian làm bài: 90 phút</i>

<span style="color:#0F766E;font-size:14pt"><b>PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.</b></span>

Câu 1. Cho hàm số $y = f(x)$ có đồ thị như hình vẽ bên dưới. Giá trị cực đại của hàm số đã cho bằng:
[[HINH_1]]
A. $1$.
B. $2$.
<u>C.</u> $3$.
D. $-1$.

Câu 2. Tính tích phân $I = \\int_0^1 \\frac{2x + 1}{x^2 + x + 1}\\,dx$. Kết quả viết dưới dạng $\\ln(a)$ với $a$ bằng:
A. $a = 2$.
<u>B.</u> $a = 3$.
C. $a = 4$.
D. $a = 5$.

Câu 3. Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $a$, $SA \\perp (ABCD)$ và $SA = a\\sqrt{3}$. Thể tích khối chóp $S.ABCD$ bằng bao nhiêu?
[FIG_RIGHT:HINH_2]
<u>A.</u> $V = \\frac{a^3\\sqrt{3}}{3}$.
B. $V = a^3\\sqrt{3}$.
C. $V = \\frac{a^3\\sqrt{3}}{2}$.
D. $V = \\frac{a^3}{3}$.
[/FIG_WRAP]

<span style="color:#0F766E;font-size:14pt"><b>PHẦN II. Câu trắc nghiệm đúng sai.</b></span>

Câu 4. Trong không gian $Oxyz$, cho mặt phẳng $(P): 2x - y + 2z - 6 = 0$ và điểm $M(1; 2; -1)$.
a) Vectơ pháp tuyến của mặt phẳng $(P)$ là $\\vec{n} = (2; -1; 2)$.
b) Điểm $M$ thuộc mặt phẳng $(P)$.
c) Khoảng cách từ điểm $M$ đến mặt phẳng $(P)$ bằng $\\frac{8}{3}$.
d) Mặt cầu tâm $M$ tiếp xúc với $(P)$ có bán kính $R = 3$.

PHẦN III. Câu trắc nghiệm trả lời ngắn.

Câu 5. Một chất điểm chuyển động với vận tốc $v(t) = 3t^2 + 2t\\,(m/s)$. Quãng đường đi được từ $t = 0$ đến $t = 2s$ là bao nhiêu mét?`;

  return {
    id: 'demo-page-1',
    pageNumber: 1,
    name: 'De_mau_Toan_12.pdf - Trang 1',
    width,
    height,
    previewDataUrl,
    originalDataUrl: previewDataUrl,
    isBlank: false,
    selected: true,
    status: 'done',
    hasTextLayer: true,
    rawPdfText: extractedText,
    figures: [fig1, fig2],
    extractedText,
    sourceType: 'demo',
    rotation: 0,
    cropBox: null,
    annotations: [],
  };
}

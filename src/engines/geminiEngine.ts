import type { ApiKeyEntry, FigureCrop, PageItem, RecognitionOptions } from '../types';
import { sanitizeExtractedRichText } from './alignmentTags';
import { trimMarginsAndScale } from './imageTools';

export const GEMINI_MODEL_LABELS: Array<{ id: string; label: string; apiModel: string }> = [
  { id: 'gemini-3.5-flash-lite', label: '🚀 Gemini 3.5 Flash Lite (Khuyên dùng)', apiModel: 'gemini-3.5-flash-lite' },
  { id: 'gemini-flash-latest', label: '🔄 Gemini Flash mới nhất', apiModel: 'gemini-flash-latest' },
  { id: 'gemini-3.8-flash', label: '⚡ Gemini 3.8 Flash', apiModel: 'gemini-3.8-flash' },
  { id: 'gemini-pro-latest', label: '💎 Gemini Pro mới nhất', apiModel: 'gemini-pro-latest' },
];

export function resolveGeminiApiModel(selectedPreset: string, customModel: string): string {
  if (selectedPreset === 'custom') {
    return customModel.trim() || 'gemini-3.5-flash-lite';
  }
  const found = GEMINI_MODEL_LABELS.find((m) => m.id === selectedPreset);
  return found ? found.apiModel : selectedPreset;
}

function isModelUnavailableError(status: number | undefined, message: string): boolean {
  if (status === 404) return true;
  return /no longer available|not found|deprecated|not supported for generateContent|models\//i.test(
    message
  );
}

async function discoverFallbackGeminiModel(
  apiKey: string,
  failedModel: string
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const models: Array<{ name?: string; supportedGenerationMethods?: string[] }> =
      data?.models || [];
    const usable = models
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => (m.name || '').replace(/^models\//, ''))
      .filter((name) => name && name !== failedModel && /gemini/i.test(name) && !/embedding|imagen|veo|tts|audio/i.test(name));

    if (usable.length === 0) return null;

    const preference = [
      'gemini-3.5-flash-lite',
      'gemini-flash-latest',
      'gemini-3.8-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash',
      'gemini-pro-latest',
    ];
    for (const pref of preference) {
      if (usable.includes(pref)) return pref;
    }
    const anyFlash = usable.find((n) => /flash/i.test(n));
    return anyFlash || usable[0];
  } catch {
    return null;
  }
}

export async function validateGeminiKey(apiKey: string): Promise<{
  status: 'valid' | 'invalid' | 'quota';
  message: string;
}> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { status: 'invalid', message: 'Key trống' };
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmed)}`
    );
    if (res.ok) {
      return { status: 'valid', message: 'Key hoạt động tốt' };
    }
    if (res.status === 429) {
      return { status: 'quota', message: 'Hết hạn mức (429)' };
    }
    const errBody = await res.json().catch(() => ({}));
    const msg = errBody?.error?.message || `Lỗi HTTP ${res.status}`;
    return { status: 'invalid', message: msg };
  } catch (err) {
    return {
      status: 'invalid',
      message: err instanceof Error ? err.message : 'Lỗi kết nối mạng',
    };
  }
}

function buildExamPrompt(
  page: PageItem,
  figures: FigureCrop[],
  options: RecognitionOptions
): string {
  const figureList =
    figures.length > 0
      ? `Trang này đã cắt sẵn ${figures.length} hình với tọa độ tương đối (x, y là % từ góc trên-trái):\n${figures
          .map(
            (f) =>
              `- [[${f.label}]]: vùng x=${Math.round(f.x * 100)}%..${Math.round(
                (f.x + f.w) * 100
              )}%, y=${Math.round(f.y * 100)}%..${Math.round((f.y + f.h) * 100)}%`
          )
          .join('\n')}\nQuy tắc đặt hình ĐÚNG VỊ TRÍ NHƯ FILE GỐC:\n- Nếu hình nằm căn giữa bên dưới đoạn văn/câu hỏi: đặt thẻ [[HINH_n]] trên một dòng riêng đúng ngay vị trí đó.\n- Nếu hình nằm BÊN PHẢI hoặc BÊN TRÁI song song cạnh một đoạn chữ/các phương án: dùng khối [FIG_RIGHT:HINH_n] hoặc [FIG_LEFT:HINH_n] ngay trước nhóm dòng song song đó và [/FIG_WRAP] ở cuối nhóm.\n- Nếu trong ảnh có thêm hình vẽ/đồ thị khác chưa có trong danh sách trên, chèn thẻ [[HINH_AUTO:x,y,w,h]] (với x,y,w,h là % 0..100, ví dụ [[HINH_AUTO:52,38,34,24]]) khoanh THẬT SÁT viền hình vẽ/đồ thị, KHÔNG lấy lẫn chữ tiêu đề hoặc đáp án xung quanh.`
      : 'Nếu có hình vẽ/đồ thị minh họa (KHÔNG phải công thức toán), chèn thẻ [[HINH_AUTO:x,y,w,h]] (x,y,w,h là % 0..100 tính từ góc trên-trái) khoanh THẬT SÁT viền hình vẽ/đồ thị, KHÔNG cắt lẫn chữ tiêu đề xung quanh. Nếu hình nằm cạnh chữ bên phải, bọc khối chữ bằng [FIG_RIGHT:HINH_1] ... [/FIG_WRAP] kèm [[HINH_AUTO:...]].';

  const rules: string[] = [
    'Bạn là chuyên gia số hóa tài liệu, bài giảng và đề thi Toán, Lý, Hóa, Sinh tiếng Việt chuẩn xác 100%, giữ nguyên bố cục, vị trí hình ảnh, màu chữ và cỡ chữ như file gốc.',
    'Chép nguyên văn tiếng Việt đầy đủ dấu, giữ đúng thứ tự tiêu đề, chương mục, câu hỏi.',
    'BỐ CỤC 2 CỘT: Nếu trang gốc chia thành 2 cột song song, bọc khối 2 cột bằng [COL_LEFT_START] ... (toàn bộ nội dung cột trái) ... [COL_RIGHT_START] ... (toàn bộ nội dung cột phải) ... [COL_END]. Không trộn dòng ngang giữa 2 cột. Bỏ qua link watermark chèn đè lặp lại.',
    'CĂN LỀ: Chỉ dùng tiền tố [CENTER] (có dấu cách sau ]) ở ĐẦU dòng căn giữa; dùng [RIGHT] (có dấu cách sau ]) ở ĐẦU dòng căn phải; dòng có 2 vế trái-phải dùng [COLS2] vế trái ||| vế phải. KHÔNG dùng thẻ đóng [/CENTER] hay [/RIGHT], KHÔNG đặt thẻ căn lề bên trong thẻ <b>/<span>.',
    'MÀU CHỮ, CỠ CHỮ & KIỂU CHỮ (BẮT BUỘC GIỮ NGUYÊN NHƯ FILE GỐC): Nếu đoạn văn, tiêu đề hoặc cụm từ có màu chữ khác đen (ví dụ xanh dương #1D4ED8, xanh ngọc #0F766E, đỏ #DC2626, tím #7E22CE...) hoặc cỡ chữ khác cỡ thường 12pt (ví dụ tiêu đề lớn 14pt, 16pt, chữ nhỏ 10pt, 11pt), hãy bọc chính xác bằng <span style="color:#RRGGBB;font-size:XXpt">...</span>. Chữ đậm bọc bằng <b>...</b>, chữ nghiêng bọc bằng <i>...</i>, gạch chân bọc bằng <u>...</u>.',
    'CÔNG THỨC TOÁN/LÝ/HÓA: Mọi công thức, ký hiệu Hy Lạp (ω, φ, π, Δ, λ...), phân số (\\frac{a}{b}), căn thức (\\sqrt{...}), hệ phương trình (\\begin{cases}...\\end{cases}), tích phân, vectơ, chỉ số trên/dưới PHẢI viết bằng LaTeX chuẩn KaTeX đặt trong $...$ (nội dòng) hoặc $$...$$ (công thức đứng riêng dòng). Không dùng ký tự đặc biệt lỗi font.',
    'Mỗi phương án trắc nghiệm A., B., C., D. hoặc ý Đúng/Sai a), b), c), d) viết trên một dòng riêng.',
    figureList,
    options.underlineCorrect
      ? 'Nếu trong ảnh gốc có phương án được gạch chân, khoanh tròn hoặc tô đậm đánh dấu đáp án đúng, hãy bọc nhãn phương án đó bằng <u>A.</u> (hoặc <u>B.</u>, <u>C.</u>, <u>D.</u>).'
      : 'Không cần đánh dấu gạch chân đáp án đúng.',
    options.keepSolutions
      ? 'Giữ nguyên cả phần Lời giải / Hướng dẫn giải nếu có trong trang.'
      : 'BỎ QUA phần Lời giải / Hướng dẫn giải, chỉ lấy phần đề bài và các phương án.',
    ...(options.removeWatermark
      ? [
          `XÓA WATERMARK: Bỏ qua hoàn toàn mọi chữ chìm, chữ xoay chéo, logo mờ hoặc đường dẫn website quảng cáo in đè nền trang${
            options.watermarkKeywords?.trim()
              ? ` (đặc biệt loại bỏ các từ khóa: ${options.watermarkKeywords.trim()})`
              : ''
          }.`,
        ]
      : []),
    ...(options.removeHeader
      ? [
          `XÓA HEADER: Bỏ qua hoàn toàn phần tiêu đề đầu trang (Header) nằm ở khoảng ${
            options.headerCutPercent || 8
          }% mép trên trang (ví dụ tên website, tên tài liệu lặp lại, số trang ở đầu trang).`,
        ]
      : []),
    ...(options.removeFooter
      ? [
          `XÓA FOOTER: Bỏ qua hoàn toàn phần chân trang (Footer) nằm ở khoảng ${
            options.footerCutPercent || 8
          }% mép dưới trang (ví dụ số trang, tên tác giả/nguồn, đường kẻ chân trang).`,
        ]
      : []),
    'Chỉ xuất nội dung văn bản + HTML định dạng + LaTeX, không thêm lời mở đầu hay giải thích thừa.',
  ];

  if (options.crossCheckPdfText && page.rawPdfText && page.rawPdfText.trim().length > 15) {
    rules.push(
      `Tham khảo lớp chữ gốc trích xuất từ PDF để đối chiếu chính tả tiếng Việt và số liệu (ký hiệu công thức hãy đọc trực tiếp từ ảnh):\n"""\n${page.rawPdfText.slice(0, 3500)}\n"""`
    );
  }

  return rules.join('\n\n');
}

async function callGeminiVisionOnce(
  apiKey: string,
  model: string,
  prompt: string,
  base64Image: string,
  mimeType: string,
  signal?: AbortSignal
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64Image,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 8192,
      },
    }),
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    const msg = errJson?.error?.message || `HTTP ${res.status}`;
    const error = new Error(msg) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }

  const data = await res.json();
  const text: string =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text || '')
      .join('') || '';
  if (!text.trim()) {
    throw new Error('Gemini trả về nội dung rỗng');
  }
  return sanitizeExtractedRichText(text);
}

export async function recognizePageWithGeminiPool(
  page: PageItem,
  figures: FigureCrop[],
  keys: ApiKeyEntry[],
  model: string,
  options: RecognitionOptions,
  preferredKeyIndex: number,
  onKeyStatusChange: (keyId: string, status: ApiKeyEntry['status'], message?: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const usableKeys = keys.filter((k) => k.key.trim().length > 0 && k.status !== 'invalid');
  if (usableKeys.length === 0) {
    throw new Error('Chưa có Gemini API Key hợp lệ. Hãy thêm Key hoặc chuyển sang chế độ Đọc trên máy (0 Key).');
  }

  const { base64, mimeType } = await trimMarginsAndScale(
    page.previewDataUrl,
    options.autoCropOptimize,
    options.sharpness
  );
  const prompt = buildExamPrompt(page, figures, options);

  let lastError: Error | null = null;
  let activeModel = model;

  for (let offset = 0; offset < usableKeys.length; offset++) {
    if (signal?.aborted) {
      throw new Error('Đã dừng nhận diện theo yêu cầu');
    }
    const keyEntry = usableKeys[(preferredKeyIndex + offset) % usableKeys.length];
    const cleanKey = keyEntry.key.trim();
    try {
      const result = await callGeminiVisionOnce(
        cleanKey,
        activeModel,
        prompt,
        base64,
        mimeType,
        signal
      );
      onKeyStatusChange(keyEntry.id, 'valid', `Hoạt động tốt (${activeModel})`);
      return result;
    } catch (err) {
      const e = err as Error & { status?: number };
      lastError = e;
      if (e.name === 'AbortError') throw e;

      // If the selected model is deprecated/unavailable for new users, auto-discover & retry with a live model
      if (isModelUnavailableError(e.status, e.message)) {
        const fallback =
          (await discoverFallbackGeminiModel(cleanKey, activeModel)) ||
          (activeModel !== 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : null);
        if (fallback && fallback !== activeModel) {
          activeModel = fallback;
          try {
            const retryRes = await callGeminiVisionOnce(
              cleanKey,
              activeModel,
              prompt,
              base64,
              mimeType,
              signal
            );
            onKeyStatusChange(keyEntry.id, 'valid', `Hoạt động tốt (${activeModel})`);
            return retryRes;
          } catch (retryErr) {
            lastError = retryErr as Error;
          }
        }
      }

      if (e.status === 429) {
        onKeyStatusChange(keyEntry.id, 'quota', 'Hết quota (429) - Tự chuyển Key');
        continue;
      }
      if ((e.status === 400 || e.status === 401 || e.status === 403) && !isModelUnavailableError(e.status, e.message)) {
        onKeyStatusChange(keyEntry.id, 'invalid', e.message);
        continue;
      }
      continue;
    }
  }

  throw lastError || new Error('Tất cả API Key đều thất bại');
}

export async function fixFormulaWithGemini(
  rawQuestionText: string,
  issueSummary: string,
  keys: ApiKeyEntry[],
  model: string
): Promise<string> {
  const usable = keys.filter((k) => k.key.trim().length > 0 && k.status !== 'invalid');
  if (usable.length === 0) {
    throw new Error('Cần ít nhất 1 Gemini API Key để nhờ AI sửa công thức lỗi.');
  }
  const cleanKey = usable[0].key.trim();
  const prompt = `Sửa lỗi cú pháp LaTeX ($...$ không cân bằng hoặc lệnh lỗi) và chuẩn hóa lại câu hỏi dưới đây. Giữ nguyên nội dung, thẻ [[HINH_n]], và định dạng đáp án <u>...</u> nếu có.\nLỗi phát hiện: ${issueSummary}\n\nNội dung cần sửa:\n${rawQuestionText}`;

  const runFix = async (mdl: string) =>
    fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        mdl
      )}:generateContent?key=${encodeURIComponent(cleanKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1 },
        }),
      }
    );

  let res = await runFix(model);
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    const msg = errJson?.error?.message || `HTTP ${res.status}`;
    if (isModelUnavailableError(res.status, msg)) {
      const fb = (await discoverFallbackGeminiModel(cleanKey, model)) || 'gemini-3.5-flash-lite';
      res = await runFix(fb);
    }
  }

  if (!res.ok) {
    throw new Error(`Không gọi được Gemini (HTTP ${res.status})`);
  }
  const data = await res.json();
  const out = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return out.trim() ? sanitizeExtractedRichText(out) : rawQuestionText;
}

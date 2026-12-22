# BHT pdf to word (v3.0.0)

Phần mềm chuyển đổi **PDF & Ảnh chụp đề thi, bài giảng Toán / Lý / Hóa / Sinh** sang **Word (`.docx`) chỉnh sửa được**, giữ nguyên bố cục, công thức chuẩn **Word Equation (OMML) / MathType / LaTeX**, màu chữ, cỡ chữ, tiếng Việt Unicode và hình vẽ tách tự động độ nét cao.

## Tính năng chính
- **4 tab Ribbon kiểu Foxit PhantomPDF:**
  - **Trang chủ:** Mở PDF/Ảnh, Nối thêm PDF, Đề mẫu, Đọc trang / nhiều trang chọn, Đọc bằng AI Gemini, Tự tách hình, Khoanh/Kéo chỉnh hình, Khử bóng ảnh, Điều chỉnh cỡ hình Word (`25%–130%`), Soát lỗi câu, Cài đặt xuất kết quả (**Bố cục** & **Công thức**) cập nhật trực tiếp khung xem trước, Xuất PDF đã sửa, Slide HTML/PPTX, Markdown/XeLaTeX (`.zip`), Xuất Word (`.docx`).
  - **Chỉnh sửa PDF (Foxit):** Thêm chữ tiếng Việt, Highlight, Gạch chân, Gạch ngang, Bút vẽ, Hình khối, Mũi tên, Xóa trắng (Whiteout), Ghi chú, Chèn ảnh/Chữ ký, Đóng dấu Watermark, Hoàn tác, Lưu PDF mới.
  - **Chọn · Cắt · Nối trang:** Chọn nhanh theo khoảng trang, nối nhiều PDF, chèn trang trắng, nhân bản, xoay 90°, cắt khung trang (Crop Page), đảo thứ tự trang, tách/trích xuất PDF.
  - **🔑 Cấu hình API Key:** Chuyển nhanh chế độ `Đọc trên máy (0 Key)` / `Văn bản` / `AI Gemini` (hỗ trợ tối đa 8 Key xoay vòng song song, tự động dò model khả dụng khi `gemini-3.5-flash-lite` hoặc model tùy chọn gặp lỗi).
- **Menu Mời ly cafe:** Thông tin phiên bản `v3.0.0`, tác giả **Bùi Hoàng Thuấn**, nút **Kiểm tra cập nhật**, đếm ngược **dùng thử 30 ngày** (gắn định danh phần cứng Windows Registry + ổ đĩa để không reset khi gỡ cài lại) và khung nhập **Key kích hoạt bản quyền** kết nối Google Sheet (`QUẢN LÝ BẢN QUYỀN BHT PDF TO WORD`).

Xem hướng dẫn thiết lập Google Sheet bản quyền cho tác giả tại [docs/HUONG_DAN_GOOGLE_SHEET_BAN_QUYEN.md](docs/HUONG_DAN_GOOGLE_SHEET_BAN_QUYEN.md).

## Phát triển & kiểm thử
```bash
npm install
npm run dev       # Chạy bản web phát triển
npm run build     # Kiểm tra TypeScript & build thư mục dist/
npx vitest run    # Chạy bộ test tự động
```

## Đóng gói ứng dụng Desktop Windows (`.exe`)
```bash
# 1. Build web bundle
npm run build

# 2. Đồng bộ sang Electron & đóng gói Setup + Portable (.exe)
cd PDF2Word-Pro-Windows
npm install
npm run dist:all
```

Tệp cài đặt và bản Portable được xuất tại `PDF2Word-Pro-Windows/release/` (không đưa file `.exe` dung lượng >100 MB vào lịch sử Git; nên đính kèm trực tiếp lên mục **GitHub Releases**).

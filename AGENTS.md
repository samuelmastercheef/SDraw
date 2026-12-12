# AGENTS.md — S Draw (Sdraw AI)

Hướng dẫn chung cho mọi AI code trên repo này (Claude Code, OpenCode, Codex, Gemini CLI…). Đây là bản gốc duy nhất: `CLAUDE.md` chỉ trỏ về đây. Mô tả tính năng và nhật ký phiên bản ở `README.md`, quy định đóng góp ở `CONTRIBUTING.md`, lệnh AI và MCP ở `docs/MCP.md`.

## Repo này là gì
- App desktop thiết kế nội thất (Electron + React + three.js, TypeScript), Node 20+. Giấy phép AGPL-3.0, người đóng góp ký `CLA.md`.
- `server/` là máy chủ riêng của Socin (Hono + SQLite), không thuộc AGPL và bị bỏ khi xuất bản công khai (`scripts/export-public.sh`). Tệp này được xuất ra bản công khai nên không ghi khoá, địa chỉ máy chủ hay đường dẫn máy riêng.

## Cấu trúc
- `src/core`: logic thuần, có test (hình học, Model3, khối mẫu, vật liệu, bảng kê, bản vẽ, DXF, lệnh AI). Không import Electron hay DOM.
- `src/main`: tiến trình Electron (cửa sổ, file, MCP bridge `mcpBridge.ts`, model trên máy, render Blender).
- `src/preload`: cầu nối `contextIsolation` giữa main và giao diện.
- `src/renderer`: giao diện React (theme Socin: Wave `#0B7F8F`, Ink `#0D1B2A`, font Be Vietnam Pro).
- `sketchup-plugin/`: plugin SketchUp (Ruby). `server/`: máy chủ, có `package.json` và test riêng.
- Đơn vị luôn là **milimét**. Gốc toạ độ 2D ở góc trên trái phòng, y hướng xuống.

## Thêm tính năng
- Lệnh cho AI (Chat, MCP, `run_steps`, skill): đăng ký vào sổ `aiTools` (`src/core/aiTools.ts`) với `id`, `description`, `inputSchema`, `access` (`read` / `edit` / `files` / `paid`), `hints` (4 chú thích MCP theo hành vi thật, `src/core/toolHints.ts`) và `run(ctx, args)`. Lệnh tự có trong MCP; thêm dòng cho lệnh mới vào bảng `src/main/mcpHints.test.ts`. Xuất file và công cụ mới đăng ký qua `src/core/extensions.ts`, không sửa thẳng giao diện.
- Khối mẫu mới: `src/core/blocks*.ts`, có cỡ có sẵn (`presets`) và phải qua kiểm tra chuẩn kích thước (có test trong `blocksCatalog.test.ts`).
- Kho tri thức `src/core/knowledge.json` là bản chép từ kho tri thức Socin: không sửa tay, cập nhật bằng `python3 scripts/sync-knowledge.py <đường dẫn repo social>`.
- Không đưa mã, ảnh, mẫu 3D hay biểu tượng của phần mềm khác vào repo nếu giấy phép không cho phép.

## Lệnh và test
```bash
npm install
npm test           # vitest, test lõi
npm run typecheck
npm run build
```
- Mọi thay đổi ở `src/core` cần có test (`*.test.ts` cạnh tệp). Khi đang sửa, chạy riêng: `npx vitest run src/core/<tên>.test.ts`.
- Giao diện: `scripts/ui-smoke.py` thử bằng Chrome không đầu. Vỏ Electron thật và hộp thoại file chưa có test tự động: ghi rõ "chưa thử trên Mac/Windows" trong PR.
- Không tắt, bỏ qua hay nới test để cho qua.

## Quy tắc
- Trả lời, commit, PR bằng tiếng Việt. Làm trên nhánh, mở PR nháp, không push thẳng `main`.
- Nâng phiên bản: `package.json`, `package-lock.json` (2 chỗ) và thêm mục `## vX.Y.Z — …` ở đầu phần phiên bản trong `README.md`.
- Không khẳng định điều chưa kiểm; ghi rõ phần chưa thử trong PR.

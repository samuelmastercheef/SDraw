# Cổng MCP của S Draw

S Draw có sẵn một máy chủ [MCP](https://modelcontextprotocol.io) để AI (Claude Desktop, Claude Code, Cursor, hoặc client MCP bất kỳ) kết nối vào app đang mở và **làm việc trực tiếp trên mô hình**: dựng hình, gán vật liệu, tự xem kết quả, ghi kích thước, lưu, xuất file, và điều khiển các phần mềm hỗ trợ của S Draw (Hunyuan3D-2, Draw Things, Tripo, Meshy, Blender). Mọi thay đổi hiện ngay trong khung 3D và hoàn tác được bằng Ctrl+Z.

## Bật và kết nối

1. Mở S Draw, vào **Dựng 3D**, bảng **AI và Skill**, tích **Cho AI kết nối (MCP)**.
2. Chọn mức **AI được phép** (xem phần Bảo mật).
3. Kết nối client:
   - **Claude Desktop**: bấm **Thêm vào Claude Desktop**, rồi thoát hẳn và mở lại Claude Desktop. S Draw ghi một mục `sdraw` vào `claude_desktop_config.json` (giữ nguyên các máy chủ khác, sao lưu file cũ thành `.bak-sdraw`).
   - **Claude Code**: bấm **Chép lệnh Claude Code** và dán vào Terminal (`claude mcp add --transport http sdraw ...`).
   - **Client nói stdio** (Cursor, Windsurf, ...): bấm **Chép cấu hình stdio** và dán vào phần `mcpServers` của client.
   - **Client nói HTTP**: bấm **Chép cấu hình HTTP** (địa chỉ `http://127.0.0.1:39217/mcp`, header `Authorization: Bearer <mã khoá>`).

Cấu hình stdio chạy chính S Draw ở chế độ Node (`ELECTRON_RUN_AS_NODE=1`) với tệp `mcpBridge.js`; cầu nối đọc địa chỉ và mã khoá trong thư mục dữ liệu của S Draw trên máy, nên **cấu hình của client không chứa mã khoá**. S Draw chưa mở thì AI nhận thông báo "S Draw chưa mở hoặc chưa bật cổng".

## Lệnh

| Nhóm | Lệnh | Mức |
|---|---|---|
| Xem | `knowledge_search` (tra kho tri thức S Draw có sẵn trong app: quy trình, số chuẩn, mẫu, vật liệu; chạy cả khi mất mạng), `model_info`, `find_faces`, `list_materials`, `list_components`, `view_snapshot` (ảnh PNG khung 3D theo hướng iso/top/front/...), `show` (chỉ cho người dùng thấy), `compose_prompt3d`, `list_skills`, `helper_tools_status`, `gen3d_status`, `list_blocks` (thư viện block), `list_products` (sản phẩm theo thông số, lưu ý kích thước), `list_product_types` (loại, cỡ có sẵn, mẫu chia mặt trước, phối màu), `quote_product` (giá tham khảo), `match_color` (màu #rrggbb lấy từ ảnh → mã vật liệu gần nhất theo ΔE), `find_color_code` (kho mã RAL Classic/Design: tìm theo mã, tên hoặc hex gần nhất), `material_bom` (bảng thống kê vật liệu), `cut_list` (bảng cắt ván cho xưởng: tấm theo vật liệu và độ dày, dán cạnh, chiều vân, xếp lên ván 1220×2440; xuất CSV hoặc PDF sơ đồ xếp ván) | read |
| Dựng hình | `room_from_photo` (ảnh cả phòng: danh sách món kèm khung tỉ lệ 0..1, một số đo thật làm thước, dựng tất cả vào mô hình), `create_product` (món hoàn chỉnh theo luồng 5 bước: loại, cỡ, chia mặt trước, màu; `colors` nhận màu nhìn thấy trên ảnh, tự khớp mã), `set_product_front` (khoang treo, đợt, ngăn kéo, hộc mở, cánh kính), `set_product_params` (sửa thông số sản phẩm, dựng lại tại chỗ giữ màu; `fix_standard` sửa theo kích thước chuẩn), `place_block` (block thư viện: sofa, ghế ăn, tủ áo, tủ bếp dưới/trên, kệ sách, tủ ngăn kéo, kệ tivi, bàn làm việc, bàn ăn, giường, cửa đi, cửa sổ, tường, sàn; mỗi tấm đã có vai trò và vật liệu), `add_furniture` (sofa, sofa chữ L, bàn chữ nhật/tròn/elip, ghế, giường, kệ sách, tủ áo theo thông số), `sketch_to_3d` (đường bao nhìn từ trên hoặc tệp .sdsketch → khối), `add_box`, `draw_rectangle`, `draw_circle`, `push_pull`, `follow_path`, `move`, `rotate`, `scale`, `copy_array`, `group`, `delete`, `boolean`, cấu kiện, `set_material`, `add_dimension`, `new_model`, `set_model_name`, `undo`, `redo` | edit |
| Chuỗi và skill | `run_steps` (nhiều lệnh thành một bước hoàn tác, dùng `$1.group_id`), `run_skill`, `save_skill`, `delete_skill` | edit |
| File | `save_model` (.sdraw3d), `export` (glb, obj, stl, pdf, dxf, svg), `drawing_set` (dàn trang tự động: mặt đứng, mặt bên, mặt cắt A-A/B-B, mặt bằng, phối cảnh, tự ghi kích thước, khung tên, chú thích MAT-xx, tờ bảng thống kê; pdf, dxf, svg, png, csv), `blender_render` (render bằng Blender chạy ngầm) | files |
| Phần mềm hỗ trợ | `helper_service` (bật/tắt máy chủ Hunyuan3D-2, mở Draw Things), `generate_3d` (Hunyuan3D-2, Tripo, Meshy, Draw Things; mô hình tạo xong vào thẳng khung 3D), `install_helper_tool` | edit / paid |

Prompt mẫu: `hoan_thien_san_pham` (quy trình ý tưởng → mô hình → vật liệu → kiểm tra bằng ảnh → bản vẽ → xuất) và `kiem_tra_mo_hinh`.

File do AI lưu hoặc xuất nằm ở `Documents/S Draw/AI` (trừ `save_model` khi mô hình đã có tệp đang mở).

## Bảo mật

- Chỉ nghe `127.0.0.1`, cần mã khoá Bearer (đổi bằng nút **Đổi mã khoá**), từ chối mọi yêu cầu có `Origin` hoặc `Host` lạ (chặn trang web gọi vào, DNS rebinding). Tệp chứa mã khoá chỉ người dùng hiện tại đọc được.
- Ba mức quyền: **Chỉ xem**, **Xem và dựng hình** (không ghi file), **Đầy đủ** (lưu, xuất, phần mềm hỗ trợ). Lệnh vượt mức bị ẩn khỏi danh sách và bị từ chối nếu vẫn gọi; `run_steps` và skill cũng được kiểm từng bước.
- Cài phần mềm và dịch vụ đám mây tốn phí (Tripo, Meshy) **luôn hiện hộp hỏi trong S Draw**, AI không tự bấm được.
- AI không gửi được lệnh shell hay mã Python: Blender chạy một kịch bản render cố định của S Draw với tham số đã kiểm; cài đặt chỉ trong danh sách công cụ có sẵn. Khoá API dịch vụ tạo hình không bao giờ đi qua cổng MCP.
- Bảng **AI đã làm** ghi các lệnh gần nhất, thời gian và lỗi.
- Mọi lệnh khai đủ 4 chú thích MCP (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) theo hành vi thật, để client MCP cảnh báo trước lệnh xoá hoặc ra ngoài máy. Quy ước ở `src/core/toolHints.ts`; bảng từng lệnh ở `src/main/mcpHints.test.ts`.

## Mở rộng

- Lệnh dựng hình mới (thuần, chạy trên mô hình): đăng ký vào sổ `aiTools` (`src/core/aiTools.ts`) với `id`, `description`, `inputSchema`, `access`, `hints` (chú thích MCP, xem `src/core/toolHints.ts`) và `run(ctx, args)`. Lệnh tự có trong MCP, trong `run_steps` và skill.
- Lệnh cần tiến trình chính (phần mềm ngoài, mạng, file): `registerMainTool` trong `src/main/aiGateway.ts`, có thể khai `confirm(args)` để hỏi người dùng trước; `def` cũng phải có `hints`. Xem `src/main/helperTools.ts` làm mẫu. Lệnh mới phải thêm một dòng vào bảng trong `src/main/mcpHints.test.ts`, thiếu thì test đỏ.

## Chat thiết kế (trợ lý trong app)

Mục **Chat thiết kế** (menu trái, nhóm 1 · Ý tưởng) là trợ lý kiểu Claude dùng **cùng bộ lệnh** với cổng MCP, cộng thêm lệnh quản lý của app:
dự án (`list_projects`, `open_project`, `create_project`, `save_to_project`, `rename_project`, `delete_project`), tài liệu (`list_documents`, `open_document`),
plugin (`list_plugins`, `set_mcp_gateway`), màn hình (`open_screen`, `app_status`), Tạo sản phẩm điền sẵn từ câu nói (`start_product`), bản vẽ phòng (`room_info`, `suggest_samples`, `add_sample_to_room`, `auto_layout_room`, `export_room`).
Cổng MCP không cần bật để chat dùng lệnh.

- Model: AI Socin qua `POST /v1/ai/agent` (máy chủ chỉ chuyển lịch sử và danh sách lệnh cho model, không giữ lịch sử, không chạy lệnh). Lệnh luôn chạy trên máy người dùng.
- Ngoại tuyến hoặc máy chủ chưa có `ANTHROPIC_API_KEY`: bộ hiểu lệnh trên máy (`core/assistant.ts`, `localPlan`) hiểu câu ngắn và lệnh gạch chéo (`/du-an`, `/tai-lieu`, `/plugin`, `/skill`, `/lenh tên {json}`...).
- Quyền riêng của chat (ô "Quyền": Chỉ xem, Xem và dựng hình, Đầy đủ). Lệnh ghi file (`files`) và tốn phí (`paid`) luôn hiện thẻ xin phép ngay trong khung chat; lệnh tốn phí hỏi mỗi lần.
- Cuộc trò chuyện lưu ở `assistant-chats.json` trong thư mục dữ liệu app (tối đa 100, giữ 4 ảnh mới nhất mỗi cuộc).
- Ở màn khác, nút **Chat** (Ctrl/Cmd+J) mở khung chat thu gọn bên phải; lệnh dựng hình chuyển sang Dựng 3D mà lượt chat vẫn chạy tiếp.

### Kho tri thức

Chat (cả AI Socin lẫn model trên máy) tra `knowledge_search` trước việc nhiều bước hoặc khi cần số chuẩn. Kho là bản chép phần S Draw của kho tri thức Socin (repo `social`, `docs/socin-pack/knowledge`: luật `rule.sdraw`, skill quy trình `sdraw.quy-trinh.*`, số chuẩn `sdraw.chuan.kich-thuoc`, thẻ mẫu `sdraw.mau.*`, thẻ bộ phận), nằm ở `src/core/knowledge.json`, tìm bằng từ khoá bỏ dấu, không cần mạng. Kho Socin đổi thì chạy `python3 scripts/sync-knowledge.py <repo social>` rồi commit `knowledge.json`.

### Model trên máy (chạy offline)

Nút **Model** dưới khung chat chọn chế độ: *Tự động* (có mạng dùng AI Socin, mất mạng hoặc máy chủ chưa có model thì chuyển sang model trên máy), *AI Socin*, *Trên máy*.
Model trên máy chạy bằng **Ollama** (cài trong mục công cụ trên máy, `brew install ollama` / `winget Ollama.Ollama`; S Draw tự bật `ollama serve` ở 127.0.0.1:11434).
Tải model chỉ khi người dùng bấm Đồng ý. Model đề xuất cho máy 16 GB RAM (đều có gọi lệnh trong thư viện Ollama):

| Model | Tải về | Ghi chú |
|---|---|---|
| `qwen3.5:4b` (mặc định) | ~3,4 GB | gọi lệnh, đọc ảnh, ngữ cảnh 256K |
| `qwen3.5:2b` | ~2,7 GB | nhẹ, cho máy 8 GB |
| `gemma4:e4b` | ~6,6 GB | Apache 2.0, phương án thay |
| `qwen3.5:9b` | ~6,6 GB | mạnh hơn, chiếm nhiều RAM |

Model nhỏ nhận bộ lệnh rút gọn (`LOCAL_CORE_TOOLS` trong `core/localLlm.ts`, 43 lệnh gồm `knowledge_search`, mô tả ngắn), `num_ctx` 16384, tắt chế độ suy nghĩ để trả lời nhanh. Không có gì ra khỏi máy khi dùng model trên máy.

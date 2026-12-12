# SDraw Asset v1

*Đặc tả mở cho model nội thất có thành phần. Văn bản này dùng giấy phép CC BY 4.0; mã tham chiếu (`src/core/sdrawAsset.ts`, `src/core/zip.ts`) dùng giấy phép MIT.*

SDraw Asset là một tệp **glTF 2.0 nhị phân (.glb) bình thường**, có thêm một phần mở rộng gốc tên `SDRAW_asset`. Phần mềm nào đọc được glTF (Blender, D5 Render, Twinmotion, three.js, Windows 3D Viewer...) đều mở được model. Phần mềm hiểu SDraw đọc thêm được loại sản phẩm, kích thước thật, từng thành phần với vai trò, vật liệu, mã màu, khối lượng và các phương án màu.

## 1. Yêu cầu với tệp .glb

| Mục | Yêu cầu |
| --- | --- |
| Định dạng | glTF 2.0 nhị phân, một bộ đệm |
| Đơn vị, trục | Mét, Y hướng lên (đúng glTF). Kích thước trong `SDRAW_asset` thì tính bằng mm |
| Thành phần | Mỗi thành phần là **một nút** có `mesh`, không xoay, không co giãn (toạ độ đỉnh đã là toạ độ thật) |
| Thông tin nút | `node.name` là tên thành phần; `node.extras.sdraw = { group, role? }` (để phần mềm chỉ đọc nút vẫn biết vai trò) |
| Vật liệu | PBR glTF. Được dùng `KHR_materials_transmission`, `KHR_materials_ior`, `KHR_materials_clearcoat`, `KHR_materials_sheen`. Mã màu đặt ở `material.extras.code` |
| Phần mở rộng | `extensions.SDRAW_asset` ở gốc; tên `SDRAW_asset` có trong `extensionsUsed`, **không** nằm trong `extensionsRequired` |

## 2. Khối `SDRAW_asset`

```json
{
  "version": "1.0",
  "id": "sd-m4x1k2-a8f3c1",
  "name": "Bàn ăn gỗ sồi 1m6",
  "category": "dining-table",
  "units": "mm",
  "dimensions": { "width": 1600, "depth": 900, "height": 750 },
  "parts": [
    {
      "node": 0, "id": "g12", "name": "Mặt bàn", "role": "mat-ban",
      "material": { "id": "m-go-soi", "name": "Gỗ sồi", "color": "#b98a5a", "pattern": "wood", "size": 600, "roughness": 0.55, "clearcoat": 0.3, "code": "SD-GO-0003" },
      "bom": { "qty": 1.44, "unit": "m²" }
    },
    { "node": 1, "id": "g18", "name": "Chân 1", "role": "chan", "color": "#222222", "bom": { "qty": 1, "unit": "cái" } }
  ],
  "variants": [
    { "id": "pa1", "name": "Sồi tự nhiên", "paints": { "g12": { "material": { "id": "m-go-soi", "name": "Gỗ sồi", "color": "#b98a5a", "size": 600 } } } }
  ],
  "tags": ["bàn ăn", "gỗ"],
  "author": "Xưởng ABC",
  "license": "CC-BY-4.0",
  "source": "https://example.com/ban-an",
  "generator": "S Draw 3.16.0",
  "created": "2026-11-28T09:00:00.000Z"
}
```

| Trường | Bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `version` | có | `"1.0"`. Phần mềm đọc v1 chấp nhận mọi bản `1.x` và bỏ qua trường lạ |
| `id` | có | Id ổn định của asset, gồm chữ, số, `._:-`, tối đa 80 ký tự |
| `name` | có | Tên hiển thị |
| `category` | không | Loại sản phẩm: `wardrobe`, `dining-table`, `sofa`, `bed`... (chữ thường, số, gạch nối) |
| `units` | có | Luôn là `"mm"` |
| `dimensions` | có | Rộng (X), sâu, cao của hộp bao, mm |
| `parts` | có | Danh sách thành phần, xem dưới |
| `variants` | không | Phương án màu, `paints` theo `id` thành phần |
| `tags`, `author`, `license`, `source` | không | Nên ghi `license` (mã SPDX như `CC-BY-4.0`, `CC0-1.0`, hoặc `proprietary`) |
| `generator` | có | Phần mềm tạo tệp |
| `created` | có | Thời điểm ISO 8601 |

**Thành phần (`parts[]`)**

| Trường | Bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `node` | có | Chỉ số nút trong glTF; mỗi nút chỉ thuộc một thành phần |
| `id` | có | Id thành phần, duy nhất trong tệp |
| `name` | có | Tên thành phần |
| `role` | nên có | Vai trò. Danh sách mở; S Draw dùng: `canh`, `ngan-keo`, `chan`, `tay-nam`, `mat-ban`, `mat-da`, `nem`, `tua-lung`, `tay-vin`, `mat-ngoi`, `khung`, `than`, `hong`, `vach-hau`, `ke`, `chan-de`, `kinh`, `thanh-treo`, `bac-thang`, `dau-giuong`, `chao-den` |
| `material` | không | Vật liệu kiểu S Draw: `id`, `name`, `color` (#rrggbb), `size` (mm một ô vân), tuỳ chọn `pattern`, `roughness`, `metalness`, `bump`, `transmission`, `clearcoat`, `clearcoatRoughness`, `sheen` (0..1), `ior` (1..2.5), `code` (≤ 60 ký tự), `credit` (nguồn và giấy phép vân, ≤ 120 ký tự) |
| `color` | không | Màu trơn khi không có vật liệu |
| `bom` | không | Khối lượng cho bảng kê: `qty` và `unit` là `m²`, `cái` hoặc `m` |

Lược đồ JSON: [`sdraw-asset-v1.schema.json`](sdraw-asset-v1.schema.json).

## 3. Gói `.sdrawpack`

Tệp zip, các mục **lưu không nén** (GLB và PNG đã nén sẵn), tên mục mã UTF-8:

| Mục | Bắt buộc | Nội dung |
| --- | --- | --- |
| `model.glb` | có | Tệp SDraw Asset ở trên |
| `manifest.json` | nên có | Bản sao khối `SDRAW_asset` cộng `"format": "sdraw-asset-pack"`, để kho model đọc nhanh mà không cần mở GLB |
| `thumbnail.png` | không | Ảnh đại diện, cạnh dài tối đa 512 px |

Khi `manifest.json` và khối trong GLB khác nhau, khối trong GLB là chuẩn.

## 4. Kiểm tra

`validateAsset(json, nodeCount)` trả `{ ok, errors, warnings }`. Lỗi làm tệp không hợp lệ (thiếu trường bắt buộc, sai kiểu, nút trùng hoặc không tồn tại, id trùng, phiên bản chính khác 1). Cảnh báo không chặn (thiếu giấy phép, tác giả, vai trò; kích thước trên 50 m; ghi `SDRAW_asset` vào `extensionsRequired`).

## 5. Dùng trong S Draw

* **Xuất GLB** luôn theo chuẩn này. **Gói .sdrawpack** thêm ảnh đại diện chụp từ khung 3D.
* **Nhập** `.glb` hoặc `.sdrawpack`: tệp SDraw giữ thành phần, vai trò, vật liệu, mã màu, phương án màu và loại sản phẩm; tệp glTF thường thì mỗi lưới thành một thành phần để tách, nhận vai trò và đổ màu tiếp.
* Công cụ AI `export` với `format: "glb"` cũng xuất theo chuẩn này.

## 6. Nhãn hiệu

Ai cũng được đọc, ghi và mở rộng định dạng này, kể cả trong phần mềm thương mại, không cần xin phép. Riêng tên "S Draw", "SDraw" và huy hiệu **SDraw Asset Compatible** là nhãn hiệu của Socin:

* Được ghi "đọc/ghi định dạng SDraw Asset" để mô tả khả năng của phần mềm.
* Dùng huy hiệu **SDraw Asset Compatible** khi tệp xuất ra qua được `validateAsset` không lỗi và tệp nhập vào giữ được thành phần, vai trò và vật liệu.
* Không đặt tên sản phẩm hay dịch vụ khiến người dùng tưởng là của S Draw.

## 7. Mở rộng

Thêm trường riêng bằng tiền tố nhà cung cấp, ví dụ `"x_ancuong": { "sku": "..." }`, trong khối gốc hoặc trong từng thành phần. Phần mềm đọc phải bỏ qua trường không biết. Thay đổi làm hỏng tương thích sẽ tăng phiên bản chính (`2.0`).

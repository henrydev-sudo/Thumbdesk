# 09 · Bản thương mại: tài khoản, tổ chức, credit

**Trạng thái: đã duyệt phạm vi ngày 06/12/2026.** Làm sau khi sửa xong các lỗi P0 và P1 của `docs/08`. Ngoại lệ đã ghi vào CLAUDE.md.

Quyết định của Henry:

- Thứ tự: sửa lỗi trước, rồi làm bản thương mại theo mục 7.
- Băm mật khẩu: thêm thư viện `@node-rs/argon2` (Argon2id, đúng chuẩn DIGINOVATE cấp 1).
- **1 credit = 1 USD.**

**Tiến độ (07/12/2026): đã làm đủ 5 giai đoạn của mục 7**, và cả câu 4, câu 5 của mục 8 (Henry để
đội code tự quyết): tổ chức được dùng khoá API riêng (chỉ trả phí phần mềm), quên mật khẩu qua email
có ngay ở bản đầu. Thêm: hạn mức nhân viên tự về lại mỗi tháng, chi phí thật của fal.ai (theo lượt)
và của phân tích chủ đề. Chi tiết ở mục 10.

Hệ quả của 1 credit = 1 USD:

- Giá từng việc là số lẻ, ví dụ Critic 0,02 credit.
- Credit lưu bằng số nguyên **millicredit** (1 credit = 1.000 mc) để cộng trừ không lệch.
- Bảng giá ở mục 4.1 là "điểm giá" để đo thử, không phải credit.
- Giá bán bằng USD chốt sau tuần đo chi phí thật (mục 4.4).

## 1. Ba loại tài khoản

| Vai | Thuộc về | Làm được |
|---|---|---|
| **Platform admin** (DIGINOVATE vận hành ThumbDesk) | Hệ thống | Tạo và khoá tổ chức. Cấp credit cho tổ chức (sau khi khách chuyển khoản). Đặt bảng giá credit. Xem dùng và chi phí thật của mọi tổ chức. Đặt lại mật khẩu cho chủ tổ chức. Không xem được nội dung thiết kế của khách nếu khách không mở quyền hỗ trợ. |
| **Org owner** (chủ tổ chức khách hàng) | Một tổ chức | Mọi việc của nhân viên. Tạo, khoá, đặt lại mật khẩu tài khoản nhân viên. Chia credit cho từng nhân viên. Xem dùng theo nhân viên, kênh, agent, ngày. Quản lý kênh, chủ đề, cài đặt agent của tổ chức. |
| **Member** (nhân viên của tổ chức) | Một tổ chức | Làm thumbnail như hiện nay. Xem số credit còn lại, đã dùng, và chi phí từng thumbnail của mình. |

Thêm hai quy định:

- Khách cá nhân là một tổ chức có một người, người đó là owner.
- Một người chỉ thuộc một tổ chức. Không có chuyển qua lại giữa tổ chức, để đúng tinh thần không có "multi-tenant switching".

## 2. Tách dữ liệu theo tổ chức

Bảng mới:

- `organizations`: tên, trạng thái (`active`, `suspended`), gói, ngày tạo.
- `users` thêm các cột:
  - `organization_id`, để trống với platform admin.
  - `role`: `platform_admin`, `org_owner` hoặc `member`.
  - `email` (duy nhất), `password_hash`, `is_disabled`, `must_change_password`.
  - `totp_secret_enc`, `last_login_at`.
- `sessions`: id ngẫu nhiên 32 byte (cookie chỉ giữ id này), `user_id`, `expires_at`, `last_seen_at`, `revoked_at`, `ip`, `user_agent`.

Bảng có thêm `organization_id`:

- projects
- channels
- standards (cùng versions, references, templates)
- agent_settings
- agent_lessons
- benchmarks
- feed_videos
- ab_tests
- files

Quy tắc tách dữ liệu:

- Mọi truy vấn lọc theo `organization_id` lấy từ phiên đăng nhập, không bao giờ lấy từ dữ liệu người dùng gửi lên.
- Lọc ở một chỗ, trong lớp `*.queries.ts`.
- Có bộ test chứng minh tổ chức A không đọc, sửa hay tải được file của tổ chức B.

Ba quy tắc tin cậy hiện có vẫn giữ nguyên:

- Ảnh gốc không bị ghi đè.
- Lịch sử chỉ được thêm, không được sửa hay xoá.
- Nguồn gốc layer không bị đổi nhãn.

Lịch sử ghi thêm người làm là ai (`actor_user_id` đã có sẵn).

## 3. Đăng nhập và bảo mật (cấp 1, Tiêu chuẩn, theo chuẩn bảo mật DIGINOVATE)

ThumbDesk là công cụ làm việc nhóm. Quên mật khẩu thì phải lấy lại được. Vì vậy dùng cấp 1: máy chủ giữ khoá, quản trị viên đặt lại được mật khẩu.

Mật khẩu:

- Băm bằng **Argon2id (m = 64 MB, t = 3, p = 1)**.
- Node 22 chưa có Argon2 sẵn, nên cần thêm thư viện `@node-rs/argon2`. Thư viện này cần duyệt (xem mục 8).
- Không bao giờ ghi mật khẩu vào log.

Phiên đăng nhập:

- Cookie `httpOnly`, `Secure`, `SameSite=Lax`.
- Đổi id phiên khi đăng nhập và khi đổi quyền.
- Đăng xuất là thu hồi phiên ở máy chủ.
- Không dùng 12 giờ thì phiên hết hạn.

Xác thực 2 bước (TOTP):

- Bắt buộc với platform admin và org owner. Khuyến khích với member.
- QR theo RFC 6238.
- Có 10 mã dự phòng dùng một lần, lưu dạng băm, chỉ hiện một lần.
- Khoá TOTP mã hoá AES-256-GCM bằng khoá trong biến môi trường.

Chống đoán mật khẩu:

- Giới hạn số lần đăng nhập và đặt lại theo email và theo IP, bằng bảng đếm trong PostgreSQL (không thêm thư viện).
- Sai 5 lần thì chờ, thời gian chờ tăng gấp đôi mỗi lần.

Quên mật khẩu (bản đầu, không cần gửi email):

- Owner đặt lại mật khẩu cho nhân viên. Platform admin đặt lại cho owner.
- Mật khẩu tạm, bắt đổi ở lần đăng nhập đầu.
- Mọi lần đặt lại đều ghi lại và báo cho chủ tài khoản ở lần đăng nhập sau.
- Đặt lại qua email để bản sau, vì cần thêm thư viện gửi email.

Tạo tài khoản nhân viên:

- Owner nhập tên và email. Hệ thống tạo mật khẩu ngẫu nhiên 16 ký tự, sinh bằng bộ sinh ngẫu nhiên an toàn, có loại bỏ thiên lệch.
- Owner thấy mật khẩu một lần để trao cho nhân viên. Nhân viên phải đổi ở lần đầu.

## 4. Credit

### 4.1 Đơn vị và giá

- 1 credit là một số tiền cố định, ví dụ 1.000 đ. Con số này cần chốt.
- Mỗi việc AI có một giá credit trong bảng `credit_prices`:
  - Bảng có phiên bản. Platform admin sửa được.
  - Mỗi lần trừ credit ghi phiên bản giá đã dùng.

Bảng giá khởi điểm để đo thử, chưa phải giá bán:

| Việc | Điểm giá (đo thử) |
|---|---|
| Brief | 1 |
| Cắt nền 1 ảnh (fal.ai) | 2 |
| Research | 2 |
| Idea (3 phương án) | 3 |
| Critic chấm 1 lần | 2 |
| Text, Layout, Color, Retouch | 1 |
| Image vẽ mới (fal.ai) | 5 |
| Coach | 1 |
| Phân tích chuẩn (Standards) | 3 |
| Xuất file, PSD, hồ sơ | 0 |

Với lần thử trong `docs/08`, một thumbnail dùng:

- Brief 1
- Cắt 2 ảnh: 4
- Research 2
- Idea 3
- Critic 5 lần: 10
- Image 5
- Text 1
- Retouch 1
- Coach 1

Tổng khoảng **28 điểm giá**. Với 1 credit = 1 USD, giá bán sẽ là số lẻ của credit, chốt sau tuần đo.

Giá bán phải chốt sau khi đo chi phí thật (mục 4.4) ít nhất một tuần. Không đặt giá theo ước đoán.

### 4.2 Sổ credit chỉ được thêm

Bảng `credit_entries` có cùng tinh thần với lịch sử thiết kế: không sửa, không xoá, mỗi dòng giữ mã băm của dòng trước. Các loại dòng:

- `grant`: admin cấp cho tổ chức, kèm số chứng từ chuyển khoản.
- `allocate` và `reclaim`: owner chia credit cho nhân viên hoặc thu về.
- `hold`: giữ chỗ khi agent bắt đầu chạy.
- `spend`: chốt khi agent chạy xong.
- `release`: trả lại phần giữ chỗ khi agent lỗi hoặc người dùng dừng.
- `adjust`: admin điều chỉnh, bắt buộc ghi lý do.

Số dư là tổng các dòng. Không có cột số dư nào để sửa tay. Có hai ví:

- **Ví tổ chức**: credit đã mua.
- **Hạn mức nhân viên**: owner đặt, có thể tự làm mới mỗi tháng.

Một lần chạy agent trừ đồng thời ví tổ chức và hạn mức của người bấm.

### 4.3 Khi chạy agent

1. Máy chủ kiểm tra đủ credit, rồi giữ chỗ đúng giá. Không đủ thì từ chối với mã `CREDITS_EXHAUSTED` và câu tiếng Việt nói rõ còn bao nhiêu, cần bao nhiêu, nhờ ai cấp thêm.
2. Agent chạy xong thì chốt `spend`. Lỗi, dừng hoặc máy chủ khởi động lại thì `release`.
3. Không thu tiền trùng:
   - Mỗi lần gọi có khoá chống trùng.
   - Riêng Critic chỉ chấm một lần cho mỗi phiên bản thiết kế, sửa luôn lỗi #9 và #10 của `docs/08`.
4. Nút AI ghi giá, đúng quy tắc "nút nói điều sẽ xảy ra": "Create with AI · 0,10 credit", "Score · 0,02 credit" (số minh hoạ).

### 4.4 Đo chi phí thật

Hiện `providers/claude.ts` chưa đọc số token mô hình trả về. Bản thương mại sẽ:

- Ghi vào mỗi `agent_runs`:
  - `model`
  - `input_tokens`, `output_tokens`, `cache_read_tokens`
  - chi phí fal.ai nếu có
  - `cost_usd` tính từ bảng giá mô hình do admin nhập
- Cho admin thấy biên lợi nhuận: credit thu được so với chi phí thật, theo tổ chức và theo agent.

Lưu ý: cổng MCP (Claude trả lời thay mô hình) chỉ dùng cho thử nghiệm nội bộ. Bản thương mại gọi API bằng khoá của DIGINOVATE (`ANTHROPIC_API_KEY`, `FAL_KEY`) trên máy chủ.

### 4.5 Người dùng thấy gì

- **Thanh trên cùng**: "12,80 credit" cho member, "Tổ chức 425,00 credit" cho owner. Có chấm trạng thái và chữ, chuyển cảnh báo khi còn dưới 10%.
- **Màn Export**: "Thumbnail này dùng 0,28 credit (≈ 0,28 USD)" (số minh hoạ), liệt kê theo agent.
- **Trang Usage**:
  - Member xem việc của mình: theo ngày, theo dự án, theo agent.
  - Owner xem thêm theo nhân viên và theo kênh, đặt hạn mức, xuất CSV.
- **Trang Admin**:
  - Danh sách tổ chức, cấp credit, bảng giá.
  - Chi phí thật so với doanh thu.
  - Khoá tổ chức.

## 5. Thanh toán

Bản đầu: khách chuyển khoản, platform admin cấp credit và ghi số chứng từ. Không cần cổng thanh toán.

Cổng tự động (VNPay, MoMo hoặc Stripe) để bản sau, vì cần thư viện và hợp đồng mới.

## 6. Màn hình mới

- Đăng nhập, đổi mật khẩu lần đầu, bật TOTP.
- `Usage` cho mọi vai.
- `Team` cho owner: nhân viên, hạn mức.
- `Admin` cho platform admin: tổ chức, cấp credit, bảng giá, chi phí.
- Thẻ credit ở thanh trên cùng và dòng chi phí ở màn Export.

Bốn màn chính (Resources, Design, Evaluate, Export) không đổi cách làm.

## 7. Thứ tự làm

| Giai đoạn | Nội dung | Kiểm tra |
|---|---|---|
| 0 | Sửa các lỗi P0 và P1 của `docs/08`: deadlock khi tải ảnh, chấm trùng. Tiền chỉ nên thu khi kết quả ổn định. | Test hiện có, cộng test tải song song. |
| 1 | Bảng `organizations` và `sessions`, cột tài khoản trong `users`, đăng nhập, đăng xuất, đổi mật khẩu, TOTP, giới hạn số lần đăng nhập. Dữ liệu hiện có chuyển vào tổ chức "DIGINOVATE", tài khoản Henry thành owner. | Checklist cấp 1 của chuẩn bảo mật (mục 9). |
| 2 | `organization_id` trên mọi bảng, lọc ở lớp queries. | Test tách tổ chức A/B cho mọi đường API và file. |
| 3 | Owner tạo, khoá, đặt lại nhân viên. Trang Team. | Test vai: member không vào được Team và Admin, kể cả gọi API trực tiếp. |
| 4 | Sổ credit, bảng giá, giữ chỗ, chốt, trả lại, ghi token và chi phí. Giá hiện trên nút. | Test: hết credit thì không chạy; agent lỗi thì trả credit; không trừ hai lần. |
| 5 | Trang Usage, trang Admin, chi phí trên Export, xuất CSV. | Đối chiếu tổng sổ với tổng `agent_runs`. |

## 8. Cần Henry quyết định

1. Duyệt mở rộng phạm vi: vai, tổ chức, trang Team, Usage, Admin. Ghi vào CLAUDE.md.
2. Duyệt thư viện `@node-rs/argon2` để băm mật khẩu theo chuẩn cấp 1, hoặc chọn `scrypt` có sẵn trong Node (không có trong chuẩn DIGINOVATE).
3. Giá trị 1 credit bằng bao nhiêu tiền, và giá bán từng việc sau tuần đo.
4. Tổ chức có được dùng khoá API riêng không. Nếu có thì không trừ credit phần mô hình, chỉ tính phí phần mềm.
5. Đặt lại mật khẩu qua email (cần dịch vụ gửi mail) ở bản đầu, hay để bản sau.

## 9. Checklist bảo mật cấp 1 (dán vào mỗi PR giai đoạn 1 đến 3)

- [ ] Mật khẩu băm Argon2id m = 64 MB, t = 3, kiểm trong review.
- [ ] Không có mật khẩu dạng chữ thường trong log hay cơ sở dữ liệu (grep log và DB).
- [ ] Mật khẩu tạm dùng một lần, bắt đổi ở lần đăng nhập đầu, mất hiệu lực khi đã đổi.
- [ ] Test chiếm phiên qua (session fixation) đạt. Đăng xuất thu hồi phiên ở máy chủ.
- [ ] Giới hạn số lần đăng nhập được chứng minh bằng script 100 lần thử.
- [ ] TOTP: quét QR bằng Google Authenticator, đăng ký, xác nhận rồi đăng nhập được.
- [ ] Tổ chức A không đọc được dự án, file hay credit của tổ chức B qua mọi đường API.

## 10. Đã quyết và đã làm thêm (07/12/2026)

**Khoá API riêng của tổ chức (câu 4).**

- Chủ tổ chức dán khoá Claude (bắt đầu bằng `sk-ant-`) và khoá fal.ai ở trang Team, thẻ "Your own AI keys".
- Khoá được mã hoá AES-256-GCM bằng `TOTP_ENCRYPTION_KEY`, không bao giờ trả về trình duyệt; chỉ hiện 4 ký tự cuối. Mỗi lần đặt hay gỡ ghi vào `account_events`, không ghi khoá.
- Khi có khoá Claude, mọi agent viết và nhìn ảnh của tổ chức gọi Claude bằng khoá đó, kể cả khi máy chủ dùng cổng MCP. Khi có khoá fal.ai, cắt nền và vẽ ảnh dùng khoá đó.
- Việc chạy bằng khoá riêng chỉ tính phí phần mềm: `own_key_percent` của bảng giá (mặc định 20%), admin sửa ở trang Admin. Nút AI hiện giá đã giảm.
- Chi phí mô hình của các lần chạy đó là của tổ chức, nên không cộng vào chi phí của DIGINOVATE trên trang Admin.
- Khoá sai: agent báo "Khoá Claude của tổ chức không dùng được. Chủ tổ chức kiểm tra khoá ở trang Team."

**Quên mật khẩu qua email (câu 5).**

- Bật khi máy chủ có `SMTP_URL`, `MAIL_FROM`, `APP_URL`. Không có thì trang đăng nhập không hiện "Forgot password?" và chủ tổ chức đặt lại như trước.
- Gửi thư bằng bộ SMTP nhỏ viết sẵn (không thêm thư viện), chỉ qua TLS, trừ máy chủ thư trên cùng máy.
- Trả lời giống nhau dù email có tài khoản hay không. Tối đa 3 thư một giờ cho một email, 10 cho một địa chỉ IP.
- Đường dẫn mang mã sau dấu `#`, nên trình duyệt không gửi mã tới máy chủ trong URL và log không có mã. Mã 32 byte ngẫu nhiên, chỉ lưu sha256, dùng một lần trong 30 phút.
- Đổi xong thì mọi phiên kết thúc. Xác thực 2 bước giữ nguyên: đặt lại mật khẩu không bỏ qua được mã điện thoại. Lần đăng nhập sau có thông báo "đã đặt lại bằng đường dẫn gửi qua email".

**Hạn mức tháng.** Chủ tổ chức tick "Refill each month" khi đặt hạn mức. Ngày 1 mỗi tháng (UTC) hạn mức về lại số đó, một lần, ghi `allocate` hoặc `reclaim` vào sổ. Máy chủ kiểm mỗi giờ và lúc khởi động.

**Chi phí thật.** fal.ai tính theo lượt: admin điền cột "Per call" của model (ví dụ `fal-ai/flux/dev`). Phân tích chủ đề ghi token và chi phí như lần chạy agent. Cổng MCP vẫn không có số token: nó chỉ dùng thử nội bộ.

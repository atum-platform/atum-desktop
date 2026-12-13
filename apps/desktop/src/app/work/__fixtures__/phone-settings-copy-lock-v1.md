# Work phone settings copy lock (fixture)

Verbatim section headings and table rows from the locked 5-locale copy for Settings › This Mac › Work › Phone access
(Design Copywriting Authority lock, 2026-12-13). Do not edit by hand: change the lock, then regenerate
`phone-settings-copy.ts` from it. `phone-settings-copy.test.ts` compares every string character for character.

## 1. Settings Pane Header, Summary, Prerequisites & Managed-Mac States

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `paneTitle` | None | Phone access | Truy cập từ điện thoại | スマートフォンからのアクセス | 手机访问 | 手機存取 |
| `paneSubtitle` | None | Choose which phones can view and respond to your personal Work threads on this Mac. | Chọn những điện thoại có thể xem và phản hồi các luồng Work cá nhân trên máy Mac này. | この Mac の個人 Work スレッドを表示・応答できるスマートフォンを選びます。 | 选择哪些手机可以查看并回应这台 Mac 上的个人 Work 会话。 | 選擇哪些手機可以檢視並回應這台 Mac 上的個人 Work 工作串。 |
| `statusActive` | None | Active | Đang bật | 有効 | 已开启 | 已開啟 |
| `statusPaused` | None | Paused | Đang tạm dừng | 一時停止中 | 已暂停 | 已暫停 |
| `statusUnavailable` | None | Unavailable | Không khả dụng | 利用不可 | 不可用 | 無法使用 |
| `statusOff` | None | Off | Đang tắt | オフ | 已关闭 | 已關閉 |
| `refreshAction` | None | Refresh | Làm mới | 更新 | 刷新 | 重新整理 |
| `refreshingStatus` | None | Refreshing… | Đang làm mới… | 更新中… | 正在刷新… | 正在重新整理… |
| `loadingPane` | None | Loading phone access… | Đang tải cài đặt truy cập từ điện thoại… | アクセス設定を読み込み中… | 正在加载手机访问设置… | 正在載入手機存取設定… |
| `summaryPhonesOne` | None | 1 paired phone | 1 điện thoại đã ghép nối | ペアリング済み 1 台 | 已配对 1 部手机 | 已配對 1 部手機 |
| `summaryPhonesCount` | 1: `{count}` (`int` / `%1$lld`) | {count} paired phones | {count} điện thoại đã ghép nối | ペアリング済み {count} 台 | 已配对 {count} 部手机 | 已配對 {count} 部手機 |
| `summaryNoPairedPhones` | None | No paired phones | Chưa ghép nối điện thoại nào | ペアリング済みのスマートフォンなし | 尚未配对手机 | 尚未配對手機 |
| `summaryProjectsOne` | None | 1 project shared | Đang chia sẻ 1 dự án | 共有中 1 件のプロジェクト | 已共享 1 个项目 | 已分享 1 個專案 |
| `summaryProjectsCount` | 1: `{count}` (`int` / `%1$lld`) | {count} projects shared | Đang chia sẻ {count} dự án | 共有中 {count} 件のプロジェクト | 已共享 {count} 个项目 | 已分享 {count} 個專案 |
| `summaryNoSharedProjects` | None | No projects shared | Chưa chia sẻ dự án nào | 共有中のプロジェクトなし | 尚未共享项目 | 尚未分享專案 |
| `managedMacTitle` | None | Phone access isn’t available on this Mac | Không thể dùng truy cập từ điện thoại trên máy Mac này | この Mac ではスマートフォンからのアクセスを利用できません | 此 Mac 无法使用手机访问 | 此 Mac 無法使用手機存取 |
| `managedMacBody` | None | This Mac is managed by an organization, so personal Work threads can’t be accessed from a phone here. | Máy Mac này do tổ chức quản lý nên các luồng Work cá nhân tại đây không thể truy cập từ điện thoại. | この Mac は組織によって管理されているため、個人の Work スレッドにスマートフォンからアクセスできません。 | 这台 Mac 由组织管理，因此无法在此从手机访问个人 Work 会话。 | 這台 Mac 由組織管理，因此無法在此從手機存取個人 Work 工作串。 |
| `companyMacTitle` | None | Phone access isn’t available on a company Mac | Không thể dùng truy cập từ điện thoại trên máy Mac công ty | 会社用 Mac ではスマートフォンからのアクセスを利用できません | 公司 Mac 无法使用手机访问 | 公司 Mac 無法使用手機存取 |
| `companyMacBody` | None | This Mac is designated as a company device. Phone access for personal Work is only available on personal Macs. | Máy Mac này được chỉ định là thiết bị của công ty. Truy cập từ điện thoại cho Work cá nhân chỉ khả dụng trên máy Mac cá nhân. | この Mac は会社用デバイスとして登録されています。個人 Work のスマートフォンアクセスは個人の Mac でのみ利用できます。 | 这台 Mac 被指定为公司设备。个人 Work 的手机访问仅适用于个人 Mac。 | 這台 Mac 被指定為公司裝置。個人 Work 的手機存取僅適用於個人 Mac。 |
| `workOffTitle` | None | Work is turned off on this Mac | Work đang tắt trên máy Mac này | この Mac では Work がオフです | 此 Mac 上的 Work 已关闭 | 此 Mac 上的 Work 已關閉 |
| `workOffBody` | None | Turn on Work on this Mac to pair a phone or share personal projects. | Hãy bật Work trên máy Mac này để ghép nối điện thoại hoặc chia sẻ dự án cá nhân. | スマートフォンをペアリングしたり個人プロジェクトを共有したりするには、この Mac で Work をオンにしてください。 | 在此 Mac 上开启 Work 后，即可配对手机或共享个人项目。 | 在此 Mac 上開啟 Work 後，即可配對手機或分享個人專案。 |
| `workNotReadyTitle` | None | Getting Work ready on this Mac | Đang chuẩn bị Work trên máy Mac này | この Mac で Work を準備中 | 正在此 Mac 上准备 Work | 正在此 Mac 上準備 Work |
| `workNotReadyBody` | None | Phone access will be available as soon as Work finishes starting on this Mac. | Quyền truy cập từ điện thoại sẽ sẵn sàng ngay khi Work khởi động xong trên máy Mac này. | この Mac で Work の起動が完了すると、スマートフォンからのアクセスを利用できます。 | 待此 Mac 上的 Work 启动完成后，即可使用手机访问。 | 待此 Mac 上的 Work 啟動完成後，即可使用手機存取。 |
| `workUpdateRequiredTitle` | None | Update Atum to use phone access | Cập nhật Atum để dùng truy cập từ điện thoại | スマートフォンアクセスを使うには Atum をアップデート | 更新 Atum 以使用手机访问 | 更新 Atum 以使用手機存取 |
| `workUpdateRequiredBody` | None | Install the latest version of Atum on this Mac to pair a phone and share personal projects. | Cài đặt phiên bản Atum mới nhất trên máy Mac này để ghép nối điện thoại và chia sẻ dự án cá nhân. | スマートフォンをペアリングして個人プロジェクトを共有するには、この Mac に最新版の Atum をインストールしてください。 | 在此 Mac 上安装最新版本的 Atum，即可配对手机并共享个人项目。 | 在此 Mac 上安裝最新版本的 Atum，即可配對手機並分享個人專案。 |
| `connectionUnavailableTitle` | None | Phone access is temporarily unavailable | Truy cập từ điện thoại tạm thời không khả dụng | スマートフォンからのアクセスは一時的に利用できません | 手机访问暂时不可用 | 手機存取暫時無法使用 |
| `connectionUnavailableBody` | None | Atum couldn’t connect this Mac for phone access right now. Check your internet connection or try again shortly. | Atum hiện chưa thể kết nối máy Mac này cho truy cập từ điện thoại. Kiểm tra kết nối mạng hoặc thử lại sau ít phút. | 現在この Mac をスマートフォンアクセス用に接続できませんでした。インターネット接続を確認するか、しばらくしてからもう一度お試しください。 | Atum 暂时无法将这台 Mac 连接至手机访问。请检查网络连接或稍后再试。 | Atum 暫時無法將這台 Mac 連線至手機存取。請檢查網路連線或稍後再試一次。 |
| `visibilityPausedTitle` | None | Phone access is paused | Truy cập từ điện thoại đang tạm dừng | スマートフォンからのアクセスが一時停止中 | 手机访问已暂停 | 手機存取已暫停 |
| `visibilityPausedBody` | None | Atum couldn’t verify your thread visibility settings on this Mac. Phone access stays paused until those settings can be read again. | Atum chưa xác minh được cài đặt hiển thị luồng trên máy Mac này. Truy cập từ điện thoại sẽ tạm dừng cho đến khi đọc lại được cài đặt đó. | この Mac でスレッドの表示設定を確認できませんでした。設定を再び読み込めるまで、スマートフォンからのアクセスは一時停止されます。 | Atum 无法确认此 Mac 上的会话可见性设置。在这些设置恢复可读之前，手机访问将保持暂停。 | Atum 無法確認此 Mac 上的工作串顯示設定。在這些設定恢復可讀取之前，手機存取將保持暫停。 |
| `privacyFootnote` | None | Hidden threads and threads filtered by hidden tags always stay on this Mac and never appear on a phone. | Các luồng bị ẩn và luồng lọc theo thẻ ẩn luôn ở lại trên máy Mac này và không bao giờ hiện trên điện thoại. | 非表示のスレッドや非表示タグで除外されたスレッドはこの Mac に留まり、スマートフォンには表示されません。 | 隐藏会话以及按隐藏标签过滤的会话始终保留在这台 Mac 上，绝不会出现在手机上。 | 隱藏工作串以及依隱藏標籤篩選的工作串始終保留在這台 Mac 上，絕不會出現在手機上。 |

## 2. Phones Section, Permissions Summary & Empty States

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `phonesSectionTitle` | None | Phones | Điện thoại | スマートフォン | 手机 | 手機 |
| `phonesSectionDescription` | None | Only phones signed in to your account can be paired with this Mac. | Chỉ những điện thoại đăng nhập cùng tài khoản của bạn mới có thể ghép nối với máy Mac này. | あなたのアカウントでサインインしているスマートフォンのみ、この Mac とペアリングできます。 | 只有登录了你账号的手机才能与这台 Mac 配对。 | 只有登入了你帳號的手機才能與這台 Mac 配對。 |
| `pairedPhonesHeading` | None | Paired with this Mac | Đã ghép nối với máy Mac này | この Mac とペアリング済み | 已与此 Mac 配对 | 已與此 Mac 配對 |
| `availablePhonesHeading` | None | Ready to pair | Sẵn sàng ghép nối | ペアリング可能 | 可配对 | 可配對 |
| `phoneStatusPaired` | None | Paired | Đã ghép nối | ペアリング済み | 已配对 | 已配對 |
| `phoneStatusNotPaired` | None | Not paired | Chưa ghép nối | 未ペアリング | 未配对 | 未配對 |
| `phoneStatusRemoved` | None | Removed | Đã gỡ | 削除済み | 已移除 | 已移除 |
| `phonePairedOn` | 1: `{date}` (`string` / `%1$@`) | Paired {date} | Ghép nối ngày {date} | {date} にペアリング | 配对于 {date} | 配對於 {date} |
| `phonePermissionsSummary` | 1: `{permissions}` (`string` / `%1$@`) | Access: {permissions} | Quyền: {permissions} | 権限：{permissions} | 权限：{permissions} | 權限：{permissions} |
| `permissionReadLabel` | None | Read | Xem | 閲覧 | 查看 | 檢視 |
| `permissionReadRequiredBadge` | None | Required | Bắt buộc | 必須 | 必需 | 必要 |
| `permissionReadDescription` | None | View visible threads, messages, and status in projects you share. | Xem các luồng hiển thị, tin nhắn và trạng thái trong những dự án bạn chia sẻ. | 共有したプロジェクト内の表示可能なスレッド、メッセージ、状態を確認できます。 | 查看你所共享项目中的可见会话、消息和状态。 | 檢視你所分享專案中的可見工作串、訊息與狀態。 |
| `permissionReplyLabel` | None | Reply | Trả lời | 返信 | 回复 | 回覆 |
| `permissionReplyDescription` | None | Send follow-up replies and answer supported questions. Replies wait for the next turn without interrupting active work. | Gửi câu trả lời tiếp theo và trả lời các câu hỏi được hỗ trợ. Câu trả lời sẽ chờ lượt tiếp theo mà không làm gián đoạn việc đang chạy. | 追加の返信や対応する質問への回答を送信できます。返信は進行中の作業を中断せず、次のターンまで待機します。 | 发送后续回复并回答受支持的问题。回复会等待下一轮处理，不会打断正在进行的工作。 | 傳送後續回覆並回答支援的問題。回覆會等待下一輪處理，不會中斷正在進行的工作。 |
| `permissionApproveLabel` | None | Approve | Phê duyệt | 承認 | 批准 | 核准 |
| `permissionApproveDescription` | None | Allow once or deny supported command requests, confirmed with Face ID or passcode on the phone. | Cho phép một lần hoặc từ chối các yêu cầu lệnh được hỗ trợ, xác nhận bằng Face ID hoặc mật mã trên điện thoại. | 対応するコマンドリクエストを今回のみ許可または拒否できます。スマートフォン側で Face ID またはパスコードによる確認が必要です。 | 允许一次或拒绝受支持的命令请求，需要在手机上通过面容 ID 或密码确认。 | 允許一次或拒絕支援的指令請求，需要在手機上透過 Face ID 或密碼確認。 |
| `pairPhoneAction` | None | Pair phone | Ghép nối điện thoại | ペアリングする | 配对手机 | 配對手機 |
| `setUpPhoneAction` | None | Set up | Thiết lập | 設定 | 设置 | 設定 |
| `editPhoneAccessAction` | None | Edit access | Sửa quyền | 権限を編集 | 编辑权限 | 編輯權限 |
| `removePhoneAction` | None | Remove | Gỡ bỏ | 削除 | 移除 | 移除 |
| `emptyPhonesTitle` | None | No phones registered yet | Chưa có điện thoại nào đăng ký | 登録済みのスマートフォンはまだありません | 尚未注册手机 | 尚未註冊手機 |
| `emptyPhonesBody` | None | Install Atum on your iPhone, sign in with the same account, and open Work to register it here. | Cài Atum trên iPhone, đăng nhập cùng tài khoản rồi mở Work để đăng ký điện thoại tại đây. | iPhone に Atum をインストールし、同じアカウントでサインインして Work を開くと、ここに登録されます。 | 在 iPhone 上安装 Atum，登录同一账号并打开 Work，即可在此注册该手机。 | 在 iPhone 上安裝 Atum，登入相同帳號並開啟 Work，即可在此註冊該手機。 |
| `emptyPairedPhonesHint` | None | Select a phone below to compare six-digit codes and turn on access from this Mac. | Chọn một điện thoại bên dưới để đối chiếu mã sáu chữ số và bật quyền truy cập từ máy Mac này. | 下からスマートフォンを選び、6 桁のコードを照合してこの Mac からのアクセスをオンにしてください。 | 在下方选择一部手机，核对六位验证码后即可在此 Mac 上开启访问权限。 | 在下方選擇一部手機，核對六位驗證碼後即可在此 Mac 上開啟存取權限。 |
| `phoneRemovedElsewhereNotice` | 1: `{phone}` (`string` / `%1$@`) | {phone} was removed from your account and no longer has access to this Mac. | {phone} đã bị gỡ khỏi tài khoản của bạn và không còn quyền truy cập máy Mac này. | {phone} はアカウントから削除されたため、この Mac へのアクセス権はなくなりました。 | {phone} 已从你的账号中移除，不再拥有此 Mac 的访问权限。 | {phone} 已從你的帳號中移除，不再擁有此 Mac 的存取權限。 |
| `pairedNoProjectsNotice` | None | Your phone is paired, but no projects are shared yet. Confirm a personal project below and turn on phone access to see its threads on your phone. | Điện thoại đã được ghép nối nhưng chưa có dự án nào được chia sẻ. Hãy xác nhận một dự án cá nhân bên dưới và bật truy cập từ điện thoại để xem luồng của dự án đó trên điện thoại. | スマートフォンはペアリング済みですが、まだ共有されたプロジェクトがありません。下で個人プロジェクトを確認し、スマートフォンアクセスをオンにするとスレッドが表示されます。 | 手机已配对，但尚未共享任何项目。请在下方确认一个个人项目并开启手机访问，即可在手机上查看其会话。 | 手機已配對，但尚未分享任何專案。請在下方確認一個個人專案並開啟手機存取，即可在手機上檢視其工作串。 |

## 3. Pairing Confirmation & Access Permissions Modal (Mac Owner Confirmation)

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `pairModalTitle` | None | Pair a phone | Ghép nối điện thoại | スマートフォンをペアリング | 配对手机 | 配對手機 |
| `pairModalNamedTitle` | 1: `{phone}` (`string` / `%1$@`) | Pair {phone} | Ghép nối {phone} | {phone} をペアリング | 配对 {phone} | 配對 {phone} |
| `pairModalSelectPhoneHint` | None | Choose one of your registered phones to pair with this Mac. | Chọn một trong các điện thoại đã đăng ký của bạn để ghép nối với máy Mac này. | この Mac とペアリングする登録済みスマートフォンを選んでください。 | 选择一部已注册的手机与此 Mac 配对。 | 選擇一部已註冊的手機與此 Mac 配對。 |
| `pairModalPhonePickerLabel` | None | Phone | Điện thoại | スマートフォン | 手机 | 手機 |
| `pairModalPhonePickerPlaceholder` | None | Choose a phone | Chọn điện thoại | スマートフォンを選択 | 选择手机 | 選擇手機 |
| `pairModalCodeHeading` | None | Compare this six-digit code | Đối chiếu mã sáu chữ số này | この 6 桁のコードを照合 | 核对此六位验证码 | 核對此六位驗證碼 |
| `pairModalCodeInstruction` | 1: `{phone}` (`string` / `%1$@`) | Open Atum on {phone}, open Work, and check that the six-digit code matches the one below before confirming. | Mở Atum trên {phone}, vào Work và kiểm tra mã sáu chữ số trùng khớp với mã bên dưới trước khi xác nhận. | {phone} で Atum の Work を開き、表示される 6 桁のコードが下のコードと一致することを確認してから確定してください。 | 在 {phone} 上打开 Atum 并进入 Work，确认显示的六位验证码与下方一致后再确认。 | 在 {phone} 上開啟 Atum 並進入 Work，確認顯示的六位驗證碼與下方一致後再確認。 |
| `pairModalCodeWarning` | None | Don’t confirm if the codes don’t match. | Không xác nhận nếu hai mã không khớp nhau. | コードが一致しない場合は確定しないでください。 | 如果验证码不一致，请勿确认。 | 如果驗證碼不一致，請勿確認。 |
| `pairModalCodeAccessibilityLabel` | 1: `{code}` (`string` / `%1$@`) | Six-digit pairing code {code} | Mã ghép nối sáu chữ số {code} | 6 桁のペアリングコード {code} | 六位配对码 {code} | 六位配對碼 {code} |
| `pairModalCodeLoading` | None | Preparing code… | Đang tạo mã… | コードを準備中… | 正在生成验证码… | 正在產生驗證碼… |
| `pairModalCodeUnavailable` | None | Couldn’t prepare a pairing code for this phone right now. | Hiện chưa tạo được mã ghép nối cho điện thoại này. | 現在このスマートフォンのペアリングコードを作成できませんでした。 | 暂时无法为此手机生成配对码。 | 暫時無法為此手機產生配對碼。 |
| `pairModalPermissionsHeading` | None | Choose what this phone can do | Chọn quyền cho điện thoại này | このスマートフォンに許可する操作 | 选择此手机可执行的操作 | 選擇此手機可執行的操作 |
| `pairModalPermissionsHint` | None | Read access is required for pairing. You can change reply and approval access anytime. | Quyền xem là bắt buộc khi ghép nối. Bạn có thể thay đổi quyền trả lời và phê duyệt bất cứ lúc nào. | ペアリングには閲覧権限が必要です。返信と承認の権限はいつでも変更できます。 | 配对需要开启查看权限。你可以随时更改回复和批准权限。 | 配對需要開啟檢視權限。你可以隨時變更回覆與核准權限。 |
| `pairModalConfirmAction` | None | Confirm codes match & pair | Xác nhận khớp mã & ghép nối | コードの一致を確認してペアリング | 确认一致并配对 | 確認一致並配對 |
| `pairModalConfirmingAction` | None | Pairing… | Đang ghép nối… | ペアリング中… | 正在配对… | 正在配對… |
| `editAccessModalTitle` | 1: `{phone}` (`string` / `%1$@`) | Access for {phone} | Quyền truy cập của {phone} | {phone} のアクセス権限 | {phone} 的访问权限 | {phone} 的存取權限 |
| `editAccessModalSubtitle` | 1: `{phone}` (`string` / `%1$@`) | Choose what {phone} can do with shared personal projects on this Mac. | Chọn những gì {phone} có thể làm với các dự án cá nhân đã chia sẻ trên máy Mac này. | この Mac で共有した個人プロジェクトに対して {phone} が行える操作を選びます。 | 选择 {phone} 可以对此 Mac 上共享的个人项目执行哪些操作。 | 選擇 {phone} 可以對此 Mac 上分享的個人專案執行哪些操作。 |
| `editAccessSaveAction` | None | Save access | Lưu quyền | 権限を保存 | 保存权限 | 儲存權限 |
| `editAccessSavingAction` | None | Saving… | Đang lưu… | 保存中… | 正在保存… | 正在儲存… |
| `permissionToggleAccessibilityLabel` | 1: `{permission}` (`string` / `%1$@`), 2: `{phone}` (`string` / `%2$@`) | Allow {permission} for {phone} | Cho phép quyền {permission} cho {phone} | {phone} に{permission}を許可 | 允许 {phone} 使用{permission}权限 | 允許 {phone} 使用{permission}權限 |
| `cancelAction` | None | Cancel | Hủy | キャンセル | 取消 | 取消 |
| `closeAction` | None | Close | Đóng | 閉じる | 关闭 | 關閉 |

## 4. Remove / Revoke Phone Confirmation & Phone Action Feedback

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `removePhoneConfirmTitle` | 1: `{phone}` (`string` / `%1$@`) | Remove {phone}? | Gỡ {phone}? | {phone} を削除しますか？ | 移除 {phone}？ | 移除 {phone}？ |
| `removePhoneConfirmBody` | 1: `{phone}` (`string` / `%1$@`) | {phone} will immediately lose access to Work on this Mac, and its read, reply, and approval permissions will be cleared. You can pair it again later by confirming a new six-digit code. | {phone} sẽ mất quyền truy cập Work trên máy Mac này ngay lập tức, đồng thời quyền xem, trả lời và phê duyệt sẽ bị xóa. Bạn có thể ghép nối lại sau bằng cách xác nhận mã sáu chữ số mới. | {phone} はこの Mac の Work にすぐアクセスできなくなり、閲覧・返信・承認の権限も解除されます。あとから新しい 6 桁のコードを確認して再ペアリングできます。 | {phone} 将立即失去此 Mac 上 Work 的访问权限，其查看、回复和批准权限也将被清除。你可以稍后通过核对新的六位验证码重新配对。 | {phone} 將立即失去此 Mac 上 Work 的存取權限，其檢視、回覆與核准權限也會一併清除。你之後可以透過核對新的六位驗證碼重新配對。 |
| `removePhoneConfirmAction` | None | Remove access | Gỡ quyền truy cập | アクセスを削除 | 移除访问权限 | 移除存取權限 |
| `removePhoneRemovingAction` | None | Removing… | Đang gỡ… | 削除中… | 正在移除… | 正在移除… |
| `phonePairedToast` | 1: `{phone}` (`string` / `%1$@`) | Paired {phone} with this Mac. | Đã ghép nối {phone} với máy Mac này. | {phone} をこの Mac とペアリングしました。 | 已将 {phone} 与此 Mac 配对。 | 已將 {phone} 與此 Mac 配對。 |
| `phoneAccessSavedToast` | 1: `{phone}` (`string` / `%1$@`) | Updated access for {phone}. | Đã cập nhật quyền cho {phone}. | {phone} のアクセス権限を更新しました。 | 已更新 {phone} 的访问权限。 | 已更新 {phone} 的存取權限。 |
| `phoneRemovedToast` | 1: `{phone}` (`string` / `%1$@`) | Removed access for {phone}. | Đã gỡ quyền truy cập của {phone}. | {phone} のアクセスを削除しました。 | 已移除 {phone} 的访问权限。 | 已移除 {phone} 的存取權限。 |

## 5. Per-Project Personal Confirmation & Phone Access Switch (Two Distinct Owner Acts)

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `projectsSectionTitle` | None | Projects on this Mac | Dự án trên máy Mac này | この Mac のプロジェクト | 此 Mac 上的项目 | 此 Mac 上的專案 |
| `projectsSectionDescription` | None | Sharing a project with your phone takes two separate steps: first confirm it is a personal project, then turn on phone access for it. | Chia sẻ một dự án với điện thoại gồm hai bước tách biệt: trước tiên xác nhận đó là dự án cá nhân, sau đó bật quyền truy cập từ điện thoại cho dự án đó. | プロジェクトをスマートフォンに共有するには 2 つの手順が必要です。まず個人プロジェクトであることを確認し、次にスマートフォンアクセスをオンにします。 | 将项目共享给手机需要两个独立步骤：先确认这是个人项目，再为其开启手机访问。 | 將專案分享給手機需要兩個獨立步驟：先確認這是個人專案，再為其開啟手機存取。 |
| `projectSwitchLabel` | None | Phone access | Truy cập từ điện thoại | スマートフォンアクセス | 手机访问 | 手機存取 |
| `projectStatusPersonal` | None | Personal | Cá nhân | 個人 | 个人 | 個人 |
| `projectStatusShared` | None | On phone | Đang bật trên điện thoại | スマートフォン共有中 | 已在手机上开启 | 已在手機上開啟 |
| `projectStatusNotConfirmed` | None | Not confirmed | Chưa xác nhận | 未確認 | 未确认 | 未確認 |
| `projectStatusFolderChanged` | None | Folder changed | Thư mục đã thay đổi | フォルダ変更済み | 文件夹已更改 | 資料夾已變更 |
| `projectStatusOrganization` | None | Organization | Tổ chức | 組織 | 组织 | 組織 |
| `projectStatusRestricted` | None | Restricted | Bị giới hạn | 制限あり | 受限 | 受限 |
| `projectNotConfirmedHint` | None | Confirm this is a personal project before you can turn on phone access. | Xác nhận đây là dự án cá nhân trước khi bạn có thể bật quyền truy cập từ điện thoại. | スマートフォンアクセスをオンにする前に、これが個人プロジェクトであることを確認してください。 | 请先确认这是个人项目，然后再开启手机访问。 | 請先確認這是個人專案，然後再開啟手機存取。 |
| `projectPersonalOffHint` | None | Confirmed as personal. Phone access stays off until you turn it on. | Đã xác nhận là dự án cá nhân. Quyền truy cập từ điện thoại vẫn tắt cho đến khi bạn bật lên. | 個人プロジェクトとして確認済みです。オンにするまでスマートフォンアクセスはオフのままです。 | 已确认为个人项目。在你手动开启前，手机访问将保持关闭。 | 已確認為個人專案。在你手動開啟前，手機存取將保持關閉。 |
| `projectPersonalOnHint` | None | Visible threads in this project can appear on your paired phones. | Các luồng hiển thị trong dự án này có thể xuất hiện trên những điện thoại đã ghép nối của bạn. | このプロジェクト内の表示可能なスレッドは、ペアリング済みのスマートフォンに表示されます。 | 此项目中的可见会话可以显示在你已配对的手机上。 | 此專案中的可見工作串可以顯示在你已配對的手機上。 |
| `projectFolderChangedHint` | None | This project’s folder moved or changed, so it was removed from phone access. Confirm it’s personal and turn on phone access again to share it. | Thư mục của dự án này đã di chuyển hoặc thay đổi nên dự án đã được gỡ khỏi quyền truy cập từ điện thoại. Hãy xác nhận lại là dự án cá nhân và bật lại quyền truy cập nếu muốn chia sẻ. | このプロジェクトのフォルダが移動または変更されたため、スマートフォンアクセスから外されました。再び共有するには個人プロジェクトとして確認し、アクセスをオンにしてください。 | 此项目的文件夹已移动或更改，因此已从手机访问中移除。如需再次共享，请重新确认为个人项目并开启手机访问。 | 此專案的資料夾已移動或變更，因此已從手機存取中移除。如需再次分享，請重新確認為個人專案並開啟手機存取。 |
| `projectOrganizationHint` | None | Claimed by an organization, so it can’t be confirmed as personal or shared with a phone here. | Dự án này thuộc tổ chức nên không thể xác nhận là dự án cá nhân hay chia sẻ với điện thoại tại đây. | 組織に紐づけられているため、ここでは個人プロジェクトとして確認したりスマートフォンに共有したりできません。 | 此项目归组织所有，因此无法在此确认为个人项目或共享给手机。 | 此專案歸組織所有，因此無法在此確認為個人專案或分享給手機。 |
| `projectRestrictedHint` | None | Restricted by organization policy and can’t be shared with a phone. | Bị giới hạn bởi chính sách của tổ chức nên không thể chia sẻ với điện thoại. | 組織のポリシーにより制限されているため、スマートフォンには共有できません。 | 受组织政策限制，无法共享给手机。 | 受組織政策限制，無法分享給手機。 |
| `projectConfirmPersonalAction` | None | Confirm as personal | Xác nhận là cá nhân | 個人として確認 | 确认为个人项目 | 確認為個人專案 |
| `projectReconfirmPersonalAction` | None | Confirm again | Xác nhận lại | もう一度確認 | 重新确认 | 重新確認 |
| `projectWithdrawPersonalAction` | None | Remove personal confirmation | Gỡ xác nhận cá nhân | 個人確認を取り消す | 撤销个人项目确认 | 撤銷個人專案確認 |
| `projectSwitchAccessibilityLabel` | 1: `{project}` (`string` / `%1$@`) | Allow {project} on paired phones | Cho phép {project} trên các điện thoại đã ghép nối | ペアリング済みスマートフォンで {project} を許可 | 允许已配对手机访问 {project} | 允許已配對手機存取 {project} |
| `projectSwitchRequiresPersonalHint` | None | Confirm as personal first to enable this switch. | Xác nhận là dự án cá nhân trước để bật công tắc này. | このスイッチを有効にするには、まず個人プロジェクトとして確認してください。 | 请先确认为个人项目以启用此开关。 | 請先確認為個人專案以啟用此開關。 |
| `emptyProjectsTitle` | None | No local projects yet | Chưa có dự án nào trên máy | ローカルプロジェクトはまだありません | 暂无本地项目 | 尚無本機專案 |
| `emptyProjectsBody` | None | Open or add a project in Work on this Mac, then come back here to confirm it as personal and turn on phone access. | Mở hoặc thêm một dự án trong Work trên máy Mac này, rồi quay lại đây để xác nhận là dự án cá nhân và bật quyền truy cập từ điện thoại. | この Mac の Work でプロジェクトを開くか追加してから、ここに戻って個人プロジェクトとして確認し、スマートフォンアクセスをオンにしてください。 | 在此 Mac 的 Work 中打开或添加项目后，再回到这里将其确认为个人项目并开启手机访问。 | 在此 Mac 的 Work 中開啟或新增專案後，再回到這裡將其確認為個人專案並開啟手機存取。 |
| `projectConfirmedToast` | 1: `{project}` (`string` / `%1$@`) | Confirmed {project} as a personal project. Phone access stays off until you turn it on. | Đã xác nhận {project} là dự án cá nhân. Quyền truy cập từ điện thoại vẫn tắt cho đến khi bạn bật lên. | {project} を個人プロジェクトとして確認しました。オンにするまでスマートフォンアクセスはオフのままです。 | 已将 {project} 确认为个人项目。在你开启前，手机访问仍保持关闭。 | 已將 {project} 確認為個人專案。在你開啟前，手機存取仍保持關閉。 |
| `projectWithdrawnToast` | 1: `{project}` (`string` / `%1$@`) | Removed personal confirmation for {project} and turned off phone access. | Đã gỡ xác nhận cá nhân cho {project} và tắt quyền truy cập từ điện thoại. | {project} の個人確認を取り消し、スマートフォンアクセスをオフにしました。 | 已撤销 {project} 的个人项目确认并关闭手机访问。 | 已撤銷 {project} 的個人專案確認並關閉手機存取。 |
| `projectSwitchOnToast` | 1: `{project}` (`string` / `%1$@`) | Phone access turned on for {project}. | Đã bật quyền truy cập từ điện thoại cho {project}. | {project} のスマートフォンアクセスをオンにしました。 | 已为 {project} 开启手机访问。 | 已為 {project} 開啟手機存取。 |
| `projectSwitchOffToast` | 1: `{project}` (`string` / `%1$@`) | Phone access turned off for {project}. | Đã tắt quyền truy cập từ điện thoại cho {project}. | {project} のスマートフォンアクセスをオフにしました。 | 已为 {project} 关闭手机访问。 | 已為 {project} 關閉手機存取。 |

## 6. Personal Project Confirmation & Withdrawal Dialogs (Explicit Act 1)

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `attestModalTitle` | None | Confirm personal project | Xác nhận dự án cá nhân | 個人プロジェクトの確認 | 确认个人项目 | 確認個人專案 |
| `attestModalNamedTitle` | 1: `{project}` (`string` / `%1$@`) | Confirm {project} is personal | Xác nhận {project} là dự án cá nhân | {project} が個人用であることを確認 | 确认 {project} 为个人项目 | 確認 {project} 為個人專案 |
| `attestModalBody` | 1: `{project}` (`string` / `%1$@`) | Confirm that {project} is your own personal project and not company or organization work. | Xác nhận rằng {project} là dự án cá nhân của riêng bạn và không phải công việc của công ty hay tổ chức. | {project} が会社や組織の仕事ではなく、あなた自身の個人プロジェクトであることを確認します。 | 请确认 {project} 是你自己的个人项目，而不是公司或组织的工作。 | 請確認 {project} 是你自己的個人專案，而不是公司或組織的工作。 |
| `attestModalSeparateStepNote` | None | Confirming a project as personal does not share it with your phone automatically. You can turn phone access on or off separately afterwards. | Việc xác nhận dự án cá nhân không tự động chia sẻ dự án với điện thoại. Bạn có thể bật hoặc tắt quyền truy cập từ điện thoại riêng sau đó. | 個人プロジェクトとして確認しても、自動的にスマートフォンへ共有されることはありません。あとからスマートフォンアクセスを個別にオン・オフできます。 | 将项目确认为个人项目不会自动将其共享给手机。之后你可以单独开启或关闭手机访问。 | 將專案確認為個人專案不會自動將其分享給手機。之後你可以單獨開啟或關閉手機存取。 |
| `attestModalFolderNote` | None | This confirmation applies to the project’s current folder on this Mac. If the folder moves or changes, phone access turns off automatically until you confirm it again. | Xác nhận này áp dụng cho thư mục hiện tại của dự án trên máy Mac này. Nếu thư mục di chuyển hoặc thay đổi, quyền truy cập từ điện thoại sẽ tự động tắt cho đến khi bạn xác nhận lại. | この確認は、この Mac 上の現在のフォルダに適用されます。フォルダが移動または変更された場合、再度確認するまでスマートフォンアクセスは自動的にオフになります。 | 此确认仅适用于项目在这台 Mac 上的当前文件夹。如果文件夹移动或更改，手机访问将自动关闭，直到你重新确认。 | 此確認僅適用於專案在這台 Mac 上的目前資料夾。如果資料夾移動或變更，手機存取將自動關閉，直到你重新確認。 |
| `attestModalOrgPriorityNote` | None | Organization policies always take priority if this Mac or project is later managed or claimed by an organization. | Chính sách của tổ chức luôn được ưu tiên nếu máy Mac hoặc dự án này về sau được tổ chức quản lý hoặc xác nhận quyền sở hữu. | この Mac やプロジェクトが今後組織によって管理または紐づけられた場合は、常に組織のポリシーが優先されます。 | 如果这台 Mac 或此项目日后由组织管理或归属组织，组织政策将始终优先。 | 如果這台 Mac 或此專案日後由組織管理或歸屬組織，組織政策將始終優先。 |
| `attestModalCheckboxLabel` | 1: `{project}` (`string` / `%1$@`) | I confirm {project} is my personal project. | Tôi xác nhận {project} là dự án cá nhân của tôi. | {project} は自分の個人プロジェクトであることを確認します。 | 我确认 {project} 是我的个人项目。 | 我確認 {project} 是我的個人專案。 |
| `attestModalConfirmAction` | None | Confirm as personal | Xác nhận là cá nhân | 個人として確認 | 确认为个人项目 | 確認為個人專案 |
| `attestModalConfirmingAction` | None | Confirming… | Đang xác nhận… | 確認中… | 正在确认… | 正在確認… |
| `withdrawAttestTitle` | 1: `{project}` (`string` / `%1$@`) | Remove personal confirmation for {project}? | Gỡ xác nhận cá nhân cho {project}? | {project} の個人確認を取り消しますか？ | 撤销 {project} 的个人项目确认？ | 撤銷 {project} 的個人專案確認？ |
| `withdrawAttestBody` | 1: `{project}` (`string` / `%1$@`) | Phone access for {project} will turn off immediately, and paired phones will no longer see its threads. Your local files and threads on this Mac won’t be changed. | Quyền truy cập từ điện thoại cho {project} sẽ tắt ngay lập tức và các điện thoại đã ghép nối sẽ không còn thấy luồng của dự án này. Tệp và luồng trên máy Mac của bạn sẽ không bị thay đổi. | {project} のスマートフォンアクセスはすぐにオフになり、ペアリング済みのスマートフォンからスレッドが表示されなくなります。この Mac 上のファイルやスレッドは変更されません。 | {project} 的手机访问将立即关闭，已配对的手机将无法再查看其会话。这台 Mac 上的本地文件和会话不会受到影响。 | {project} 的手機存取將立即關閉，已配對的手機將無法再檢視其工作串。這台 Mac 上的本機檔案與工作串不會受到影響。 |
| `withdrawAttestConfirmAction` | None | Remove confirmation | Gỡ xác nhận | 確認を取り消す | 撤销确认 | 撤銷確認 |
| `withdrawAttestRemovingAction` | None | Removing… | Đang gỡ… | 取り消し中… | 正在撤销… | 正在撤銷… |

## 7. Error, Retry & Session States

| Export Key (`src.app.work.phone-settings-copy.copies.*`) | Placeholders & Types | `en` | `vi` | `ja` | `zh` | `zh-Hant` |
| --- | --- | --- | --- | --- | --- | --- |
| `retryAction` | None | Try again | Thử lại | 再試行 | 重试 | 重試 |
| `signInAgainAction` | None | Sign in again | Đăng nhập lại | もう一度サインイン | 重新登录 | 重新登入 |
| `errorLoadFailedTitle` | None | Couldn’t load phone access settings | Chưa tải được cài đặt truy cập từ điện thoại | スマートフォンアクセス設定を読み込めませんでした | 无法加载手机访问设置 | 無法載入手機存取設定 |
| `errorLoadFailedBody` | None | Check your internet connection and try again. | Kiểm tra kết nối mạng rồi thử lại. | インターネット接続を確認して、もう一度お試しください。 | 请检查网络连接后重试。 | 請檢查網路連線後再試一次。 |
| `errorPhonesLoadFailed` | None | Couldn’t load your registered phones right now. Try again. | Hiện chưa tải được danh sách điện thoại đã đăng ký. Hãy thử lại. | 現在、登録済みのスマートフォンを読み込めませんでした。もう一度お試しください。 | 暂时无法加载你已注册的手机。请重试。 | 暫時無法載入你已註冊的手機。請再試一次。 |
| `errorProjectsLoadFailed` | None | Couldn’t load your local projects right now. Try again. | Hiện chưa tải được danh sách dự án trên máy. Hãy thử lại. | 現在、ローカルプロジェクトを読み込めませんでした。もう一度お試しください。 | 暂时无法加载你的本地项目。请重试。 | 暫時無法載入你的本機專案。請再試一次。 |
| `errorPairFailed` | 1: `{phone}` (`string` / `%1$@`) | Couldn’t pair {phone} right now. Check your connection and try again. | Hiện chưa thể ghép nối {phone}. Kiểm tra kết nối rồi thử lại. | 現在 {phone} をペアリングできませんでした。接続を確認してもう一度お試しください。 | 暂时无法配对 {phone}。请检查网络后重试。 | 暫時無法配對 {phone}。請檢查網路後再試一次。 |
| `errorSaveAccessFailed` | 1: `{phone}` (`string` / `%1$@`) | Couldn’t update access for {phone}. Your previous permissions are still active. | Chưa cập nhật được quyền cho {phone}. Các quyền trước đó vẫn được giữ nguyên. | {phone} のアクセス権限を更新できませんでした。以前の権限がそのまま有効です。 | 无法更新 {phone} 的访问权限。之前的权限仍保持不变。 | 無法更新 {phone} 的存取權限。先前的權限仍維持不變。 |
| `errorRemovePhoneFailed` | 1: `{phone}` (`string` / `%1$@`) | Couldn’t remove {phone} right now. Try again. | Hiện chưa thể gỡ {phone}. Hãy thử lại. | 現在 {phone} を削除できませんでした。もう一度お試しください。 | 暂时无法移除 {phone}。请重试。 | 暫時無法移除 {phone}。請再試一次。 |
| `errorAttestFailed` | 1: `{project}` (`string` / `%1$@`) | Couldn’t confirm {project} as personal right now. Try again. | Hiện chưa thể xác nhận {project} là dự án cá nhân. Hãy thử lại. | 現在 {project} を個人プロジェクトとして確認できませんでした。もう一度お試しください。 | 暂时无法将 {project} 确认为个人项目。请重试。 | 暫時無法將 {project} 確認為個人專案。請再試一次。 |
| `errorAttestRestricted` | 1: `{project}` (`string` / `%1$@`) | {project} can’t be confirmed as personal because of an organization restriction. | Không thể xác nhận {project} là dự án cá nhân do giới hạn từ tổ chức. | 組織の制限により、{project} は個人プロジェクトとして確認できません。 | 由于组织限制，无法将 {project} 确认为个人项目。 | 由於組織限制，無法將 {project} 確認為個人專案。 |
| `errorWithdrawAttestFailed` | 1: `{project}` (`string` / `%1$@`) | Couldn’t remove personal confirmation for {project} right now. Try again. | Hiện chưa thể gỡ xác nhận cá nhân cho {project}. Hãy thử lại. | 現在 {project} の個人確認を取り消せませんでした。もう一度お試しください。 | 暂时无法撤销 {project} 的个人项目确认。请重试。 | 暫時無法撤銷 {project} 的個人專案確認。請再試一次。 |
| `errorProjectSwitchFailed` | 1: `{project}` (`string` / `%1$@`) | Couldn’t update phone access for {project}. Your previous setting is unchanged. | Chưa cập nhật được quyền truy cập từ điện thoại cho {project}. Cài đặt trước đó không thay đổi. | {project} のスマートフォンアクセスを更新できませんでした。以前の設定のままです。 | 无法更新 {project} 的手机访问设置。之前的设置未更改。 | 無法更新 {project} 的手機存取設定。先前的設定未變更。 |
| `errorProjectFolderChanged` | 1: `{project}` (`string` / `%1$@`) | The folder for {project} changed before this update finished. Confirm it as personal again before turning on phone access. | Thư mục của {project} đã thay đổi trước khi cập nhật hoàn tất. Hãy xác nhận lại là dự án cá nhân trước khi bật quyền truy cập từ điện thoại. | 更新が完了する前に {project} のフォルダが変更されました。スマートフォンアクセスをオンにする前に、もう一度個人プロジェクトとして確認してください。 | 此更新完成前，{project} 的文件夹已发生更改。请先重新确认为个人项目，再开启手机访问。 | 此更新完成前，{project} 的資料夾已發生變更。請先重新確認為個人專案，再開啟手機存取。 |
| `errorRateLimited` | None | Too many attempts. Wait a moment and try again. | Bạn thử quá nhiều lần. Đợi một chút rồi thử lại. | 試行回数が多すぎます。少し待ってから、もう一度お試しください。 | 尝试次数过多。请稍候再试。 | 嘗試次數過多。請稍候再試。 |
| `errorOffline` | None | You’re offline. Connect to the internet to update phone access. | Bạn đang ngoại tuyến. Kết nối mạng để cập nhật quyền truy cập từ điện thoại. | オフラインです。スマートフォンアクセスを更新するにはインターネットに接続してください。 | 当前处于离线状态。请连接网络以更新手机访问设置。 | 目前處於離線狀態。請連線至網路以更新手機存取設定。 |
| `errorSessionExpiredTitle` | None | Sign in again to manage phone access | Đăng nhập lại để quản lý truy cập từ điện thoại | スマートフォンアクセスを管理するには再度サインイン | 请重新登录以管理手机访问 | 請重新登入以管理手機存取 |
| `errorSessionExpiredBody` | None | Your session expired. Sign in again to pair phones or change project access. | Phiên đăng nhập đã hết hạn. Đăng nhập lại để ghép nối điện thoại hoặc thay đổi quyền truy cập dự án. | セッションの有効期限が切れました。スマートフォンのペアリングやプロジェクトのアクセス設定を変更するには、もう一度サインインしてください。 | 登录已过期。请重新登录以配对手机或更改项目访问设置。 | 登入已過期。請重新登入以配對手機或變更專案存取設定。 |
| `errorStateChangedNotice` | None | Phone access settings changed elsewhere. Showing the latest status. | Cài đặt truy cập từ điện thoại vừa thay đổi ở nơi khác. Đang hiển thị trạng thái mới nhất. | スマートフォンアクセス設定が別の場所で変更されました。最新の状態を表示しています。 | 手机访问设置已在其他地方更改。当前显示最新状态。 | 手機存取設定已在其他地方變更。目前顯示最新狀態。 |
| `errorGeneric` | None | Something went wrong. Try again in a moment. | Đã xảy ra lỗi. Hãy thử lại sau giây lát. | 問題が発生しました。しばらくしてからもう一度お試しください。 | 出了点问题。请稍后再试。 | 發生錯誤。請稍後再試一次。 |

import { Link, useLocation } from "react-router";
import { ArrowLeft, CalendarCheck, CircleHelp, ShieldCheck, Star, LockKeyhole, FileText } from "lucide-react";

const pages = {
  "/faq": { title: "Câu hỏi thường gặp", intro: "Thông tin hữu ích giúp bạn tìm sân, đặt lịch và tham gia các hoạt động trên SportLink.", icon: CircleHelp, items: [
    ["Làm thế nào để tìm sân?", "Chọn mục Tìm sân, lọc theo môn thể thao, khu vực hoặc ngày giờ. Mở trang chi tiết sân để xem thông tin và các khung giờ còn trống."],
    ["Đặt sân trực tuyến như thế nào?", "Chọn sân và khung giờ phù hợp, kiểm tra thông tin trong giỏ rồi làm theo hướng dẫn xác nhận và thanh toán trên màn hình."],
    ["Làm sao để xem lịch đặt?", "Đăng nhập và mở mục Lịch đặt sân để xem trạng thái, thời gian và thông tin các lượt đặt gắn với tài khoản."],
    ["Giá sân có thể thay đổi không?", "Giá có thể khác nhau theo sân, ngày và khung giờ. Hãy kiểm tra giá hiển thị tại thời điểm chọn lịch trước khi xác nhận."],
    ["Cần hỗ trợ khi đặt sân thì liên hệ ai?", "Liên hệ cụm sân theo thông tin trên trang chi tiết hoặc gửi email đến support@sportlink.vn, kèm mã đặt sân nếu có."],
  ] },
  "/rules": { title: "Quy định đặt sân", intro: "Vui lòng kiểm tra thông tin đặt chỗ và tuân thủ quy định của cụm sân để buổi chơi diễn ra thuận lợi.", icon: ShieldCheck, items: [
    ["Thông tin đặt chỗ", "Cung cấp thông tin liên hệ chính xác, chọn đúng sân, ngày và khung giờ. Đặt chỗ hoàn tất khi hệ thống hoặc cụm sân xác nhận."],
    ["Thanh toán", "Thực hiện thanh toán theo phương thức và thời hạn được thông báo. Hãy lưu xác nhận thanh toán để tiện đối chiếu."],
    ["Đến sân đúng giờ", "Nên có mặt trước giờ bắt đầu để làm thủ tục. Thời lượng sử dụng sân tính theo khung giờ đã đặt; đến muộn không tự động kéo dài thời gian thuê."],
    ["Sử dụng sân có trách nhiệm", "Tuân thủ hướng dẫn của nhân viên, giữ gìn trang thiết bị và vệ sinh chung; không gây ảnh hưởng đến người chơi khác."],
    ["Sân không thể phục vụ", "Nếu có bảo trì, thời tiết xấu hoặc sự cố, cụm sân sẽ thông báo và hướng dẫn phương án đổi lịch hoặc xử lý khoản thanh toán."],
  ] },
  "/cancellation": { title: "Quy định hủy và hoàn tiền", intro: "Điều kiện hủy và hoàn tiền có thể khác nhau giữa các cụm sân. Hãy xem điều kiện cụ thể trước khi xác nhận đặt chỗ.", icon: CalendarCheck, items: [
    ["Cách gửi yêu cầu hủy", "Mở mục Lịch đặt sân, chọn lượt đặt cần hủy và làm theo hướng dẫn. Nếu không thấy tùy chọn hủy, vui lòng liên hệ trực tiếp cụm sân hoặc bộ phận hỗ trợ."],
    ["Thời hạn và phí hủy", "Thời hạn hủy, mức phí (nếu có) và điều kiện hoàn tiền do từng cụm sân quy định. Điều kiện áp dụng cần được nêu trong chi tiết đặt chỗ hoặc xác nhận."],
    ["Thời gian hoàn tiền", "Nếu đủ điều kiện hoàn tiền, thời gian nhận tiền phụ thuộc phương thức thanh toán và đơn vị xử lý. Có thể cần mã đặt chỗ và bằng chứng giao dịch để tra soát."],
    ["Hủy do thời tiết hoặc sự cố sân", "Khi cụm sân phải hủy lịch, hãy làm theo phương án đổi lịch hoặc hoàn tiền mà cụm sân thông báo."],
    ["Đặt nhầm hoặc thanh toán lỗi", "Liên hệ hỗ trợ sớm, kèm mã đặt chỗ, thời điểm giao dịch và xác nhận thanh toán nếu có. Không gửi mật khẩu hoặc mã OTP."],
  ] },
  "/reputation": { title: "Điểm uy tín người chơi", intro: "Điểm uy tín phản ánh lịch sử tham gia và tương tác của tài khoản trên SportLink. Điểm hiển thị theo thang từ 0 đến 5.", icon: Star, items: [
    ["Cách ghi nhận điểm", "Điểm có thể thay đổi theo hoạt động được hệ thống ghi nhận, gồm hoàn thành lượt đặt, hủy sát giờ, không đến sân và đánh giá từ người chơi khác."],
    ["Mốc xếp hạng", "Từ 4,5 điểm: Rất uy tín; từ 3,5 đến dưới 4,5: Uy tín tốt; từ 2,0 đến dưới 3,5: Cảnh báo; dưới 2,0: Hạn chế."],
    ["Ảnh hưởng của điểm thấp", "Khi điểm xuống dưới 2,0, một số chức năng tài khoản có thể bị hạn chế trong thời gian hệ thống quy định. Điểm được cập nhật và lịch sử thay đổi có thể xem trong hồ sơ uy tín."],
    ["Đánh giá và báo cáo", "Đánh giá cần phản ánh trải nghiệm thực tế và dùng ngôn từ phù hợp. Báo cáo vi phạm cần có thông tin cụ thể để đội ngũ xem xét; việc gửi báo cáo không đồng nghĩa vi phạm đã được kết luận."],
    ["Yêu cầu kiểm tra lại", "Nếu cho rằng điểm hoặc đánh giá bị ghi nhận nhầm, hãy liên hệ support@sportlink.vn và cung cấp tài khoản, lượt đặt liên quan cùng nội dung cần kiểm tra."],
  ] },
  "/privacy": { title: "Chính sách bảo mật thông tin", intro: "SportLink sử dụng thông tin cần thiết để vận hành tài khoản, hỗ trợ đặt sân và cải thiện dịch vụ.", icon: LockKeyhole, items: [
    ["Thông tin được cung cấp", "Thông tin có thể gồm tên, email, số điện thoại, thông tin hồ sơ, nội dung hỗ trợ và dữ liệu phát sinh khi sử dụng dịch vụ."],
    ["Mục đích sử dụng", "Thông tin được dùng để tạo và bảo vệ tài khoản, xử lý đặt sân, gửi thông báo liên quan, hỗ trợ người dùng và duy trì an toàn hệ thống."],
    ["Chia sẻ thông tin", "Thông tin cần thiết về lượt đặt có thể được chia sẻ với cụm sân để phục vụ đặt chỗ. Dữ liệu cũng có thể được xử lý bởi nhà cung cấp dịch vụ liên quan, theo phạm vi cần thiết để vận hành thanh toán hoặc hệ thống."],
    ["Bảo vệ tài khoản", "Hãy giữ bí mật mật khẩu và mã xác thực, đăng xuất trên thiết bị dùng chung và báo ngay cho SportLink nếu nghi ngờ tài khoản bị truy cập trái phép."],
    ["Quyền và yêu cầu của bạn", "Bạn có thể xem, cập nhật thông tin hồ sơ trong phạm vi chức năng cung cấp hoặc liên hệ support@sportlink.vn để gửi yêu cầu liên quan đến dữ liệu cá nhân."],
  ] },
  "/terms": { title: "Điều khoản sử dụng", intro: "Khi tạo tài khoản hoặc sử dụng SportLink, bạn đồng ý sử dụng dịch vụ đúng mục đích và tuân thủ các điều khoản dưới đây.", icon: FileText, items: [
    ["Tài khoản người dùng", "Cung cấp thông tin chính xác, bảo vệ thông tin đăng nhập và chịu trách nhiệm về hoạt động phát sinh từ tài khoản của bạn. Không mạo danh hoặc sử dụng tài khoản để gây ảnh hưởng đến người khác."],
    ["Đặt chỗ và dịch vụ sân", "SportLink hỗ trợ kết nối người chơi với cụm sân. Tình trạng sân, giá, nội quy tại địa điểm và điều kiện giao dịch cần được kiểm tra trong thông tin đặt chỗ và xác nhận từ cụm sân."],
    ["Nội dung và hành vi", "Không đăng tải nội dung trái pháp luật, đe dọa, quấy rối, lừa đảo hoặc xâm phạm quyền của người khác. Đánh giá và báo cáo phải trung thực, phù hợp và liên quan đến trải nghiệm thực tế."],
    ["Tạm ngưng hoặc hạn chế", "SportLink có thể áp dụng biện pháp phù hợp khi phát hiện dấu hiệu lạm dụng, vi phạm điều khoản hoặc rủi ro an toàn; người dùng có thể liên hệ hỗ trợ để yêu cầu xem xét."],
    ["Cập nhật điều khoản", "Điều khoản có thể được cập nhật khi dịch vụ thay đổi. Bản cập nhật sẽ được đăng trên trang này; việc tiếp tục sử dụng dịch vụ sau khi cập nhật đồng nghĩa bạn chấp nhận nội dung mới."],
    ["Liên hệ", "Nếu có câu hỏi về điều khoản hoặc dịch vụ, vui lòng gửi email đến support@sportlink.vn."],
  ] },
};

export default function HelpPages() {
  const { pathname } = useLocation();
  const page = pages[pathname as keyof typeof pages] ?? pages["/faq"];
  const Icon = page.icon;
  return <div className="min-h-[60vh] bg-slate-50 px-4 py-10 sm:px-6 lg:py-16"><div className="mx-auto max-w-4xl">
    <Link to="/" className="mb-8 inline-flex items-center gap-2 text-sm font-semibold text-blue-700"><ArrowLeft size={16} /> Về trang chủ</Link>
    <header className="mb-8 rounded-2xl bg-gradient-to-r from-blue-700 to-indigo-700 p-7 text-white shadow-lg sm:p-10"><span className="mb-4 inline-flex rounded-xl bg-white/15 p-3"><Icon size={26} /></span><h1 className="text-3xl font-black sm:text-4xl">{page.title}</h1><p className="mt-3 max-w-2xl leading-7 text-blue-100">{page.intro}</p></header>
    <div className="space-y-4">{page.items.map(([title, body], i) => <article key={title} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><h2 className="flex gap-3 text-lg font-bold text-slate-900"><span className="text-blue-600">{String(i + 1).padStart(2, "0")}</span>{title}</h2><p className="mt-3 leading-7 text-slate-600">{body}</p></article>)}</div>
    <p className="mt-8 text-center text-sm text-slate-500">Cần hỗ trợ thêm? <a className="font-semibold text-blue-700 hover:underline" href="mailto:support@sportlink.vn">Liên hệ SportLink</a></p>
  </div></div>;
}

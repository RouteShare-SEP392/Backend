type IssueAudience = "BOTH" | "PASSENGER" | "DRIVER";
type BookingRequirement = "CONFIRMED_HISTORY" | "BOARD" | "ABSENCE";

interface SupportIssueSeed {
  key: string;
  label: string;
  prompt: string;
  audience: IssueAudience;
  answerRequired?: boolean;
  tripWide?: boolean;
  bookingRequirement?: BookingRequirement;
}

export const SUPPORT_TOPICS: ReadonlyArray<{
  key: string;
  label: string;
  issues: readonly SupportIssueSeed[];
}> = [
  {
    key: "pickup_dropoff",
    label: "Đón, trả khách",
    issues: [
      {
        key: "driver_no_show",
        label: "Tài xế không đến",
        audience: "PASSENGER",
        prompt: "Bạn đã chờ ở đâu?",
      },
      {
        key: "passenger_no_show",
        label: "Hành khách không đến",
        audience: "DRIVER",
        prompt: "Bạn đã chờ ở đâu?",
      },
      {
        key: "disputed_boarding",
        label: "Hệ thống ghi đã lên xe nhưng tôi chưa lên",
        audience: "PASSENGER",
        prompt: "Điều gì đã xảy ra tại điểm đón?",
        bookingRequirement: "BOARD",
      },
      {
        key: "disputed_absence",
        label: "Tôi đã có mặt tại điểm đón",
        audience: "PASSENGER",
        prompt: "Bạn đã chờ ở đâu?",
        bookingRequirement: "ABSENCE",
      },
      {
        key: "wrong_dropoff",
        label: "Tôi được trả sai điểm",
        audience: "PASSENGER",
        prompt: "Bạn thực tế xuống xe ở đâu?",
        bookingRequirement: "BOARD",
      },
    ],
  },
  {
    key: "payment",
    label: "Tiền chuyến",
    issues: [
      {
        key: "cash_difference",
        label: "Tôi đã trả khác số tiền trên app",
        audience: "PASSENGER",
        prompt: "Bạn đã trả bao nhiêu?",
        answerRequired: true,
      },
      {
        key: "receipt_state",
        label: "App hiển thị sai trạng thái thu tiền",
        audience: "BOTH",
        prompt: "Khoản tiền nào đã được trả hoặc nhận?",
      },
      {
        key: "unpaid_fare",
        label: "Tôi chưa thu được tiền chuyến",
        audience: "DRIVER",
        prompt: "Điều gì đã xảy ra khi thu tiền?",
        bookingRequirement: "BOARD",
      },
    ],
  },
  {
    key: "lost_items",
    label: "Đồ thất lạc",
    issues: [
      {
        key: "left_item",
        label: "Tôi để quên đồ trên xe",
        audience: "PASSENGER",
        prompt: "Bạn để quên món gì và nhớ để ở đâu?",
        answerRequired: true,
        bookingRequirement: "BOARD",
      },
      {
        key: "found_item",
        label: "Tôi tìm thấy đồ của khách",
        audience: "DRIVER",
        prompt: "Bạn tìm thấy món gì?",
        answerRequired: true,
        bookingRequirement: "BOARD",
      },
    ],
  },
  {
    key: "safety",
    label: "An toàn",
    issues: [
      {
        key: "unsafe_driving",
        label: "Lái xe nguy hiểm",
        audience: "PASSENGER",
        prompt: "Sự việc xảy ra ở đoạn nào?",
      },
      {
        key: "accident",
        label: "Tai nạn trong chuyến",
        audience: "BOTH",
        prompt: "Sự việc xảy ra ở đoạn nào?",
        tripWide: true,
      },
      {
        key: "unsafe_vehicle",
        label: "Xe không an toàn",
        audience: "BOTH",
        prompt: "Xe gặp vấn đề gì?",
        tripWide: true,
      },
    ],
  },
  {
    key: "conduct",
    label: "Ứng xử",
    issues: [
      {
        key: "offensive_behavior",
        label: "Lời lẽ xúc phạm",
        audience: "BOTH",
        prompt: "Bạn có thể mô tả ngắn điều đã xảy ra không?",
      },
      {
        key: "harassment",
        label: "Quấy rối",
        audience: "BOTH",
        prompt: "Bạn có thể mô tả ngắn điều đã xảy ra không?",
      },
      {
        key: "threat",
        label: "Đe dọa",
        audience: "BOTH",
        prompt: "Bạn có thể mô tả ngắn điều đã xảy ra không?",
      },
    ],
  },
  {
    key: "other",
    label: "Khác",
    issues: [
      {
        key: "other",
        label: "Vấn đề khác về lượt đặt này",
        audience: "BOTH",
        prompt: "Bạn cần hỗ trợ việc gì?",
        answerRequired: true,
      },
    ],
  },
];

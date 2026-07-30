export type StaffRole = "admin" | "kitchen" | "waiter" | "cashier";

export function homeForRole(role: StaffRole) {
  switch (role) {
    case "kitchen":
      return "/pos";
    case "waiter":
      return "/pos";
    case "cashier":
      return "/pos";
    default:
      return "/pos";
  }
}

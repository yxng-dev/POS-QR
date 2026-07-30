export type StaffRole = "admin" | "kitchen" | "waiter" | "cashier";

export function homeForRole(role: StaffRole) {
  switch (role) {
    case "kitchen":
      return "/kitchen";
    case "waiter":
      return "/pos";
    case "cashier":
      return "/admin/history";
    default:
      return "/admin";
  }
}

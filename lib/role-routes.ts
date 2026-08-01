export type StaffRole = "admin" | "kitchen" | "waiter" | "cashier";

export function homeForRole(role: StaffRole) {
  switch (role) {
    case "kitchen":
      return "/kitchen";
    case "waiter":
      return "/tables";
    case "cashier":
      return "/tables";
    default:
      return "/tables";
  }
}

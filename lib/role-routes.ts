import type { StaffProfile } from "@/lib/use-staff-auth";

export function homeForRole(role: StaffProfile["role"]) {
  switch (role) {
    case "kitchen":
      return "/kitchen";
    case "waiter":
      return "/admin/orders";
    case "cashier":
      return "/admin/history";
    default:
      return "/admin";
  }
}

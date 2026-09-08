import { z } from "zod";

const role = z.enum(["admin", "waiter", "cashier", "kitchen"]);
const name = z.string().trim().min(1).max(120);
const password = z.string().min(8).max(128);
export const staffCreateSchema = z.object({
  username: z.string().trim().toLowerCase().min(3).max(64).regex(/^[a-z0-9._-]+$/),
  password, name, role,
}).strict();
export const staffUpdateSchema = z.object({
  id: z.string().uuid(), password: password.optional(), is_active: z.boolean().optional(),
  name: name.optional(), role: role.optional(),
}).strict().refine(value => Object.keys(value).length > 1);
export const staffDeleteSchema = z.object({ id: z.string().uuid() }).strict();

export function isActiveStaffRole(staff: { role: string; is_active: boolean } | null, roles: readonly string[]) {
  return staff?.is_active === true && roles.includes(staff.role);
}

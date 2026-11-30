import { SessionOptions } from "iron-session";

export interface SessionUser {
  id: number;
  email: string;
  role: "SUPER_ADMIN" | "HR_MANAGER" | "EMPLOYEE";
  employeeId?: number | null;
  employeeCode?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  mustChangePassword?: boolean;
}

export interface SessionData {
  user?: SessionUser;
  isLoggedIn: boolean;
}

export const sessionOptions: SessionOptions = {
  password:
    process.env.SESSION_SECRET ||
    "hr-management-dev-session-secret-change-in-production-32chars",
  cookieName: "hrms_session",
  cookieOptions: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 8,
    path: "/",
  },
};

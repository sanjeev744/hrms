import { prisma } from "./prisma";

export type SaturdayOffPolicy = "NONE" | "ALL" | "ALTERNATE_2_4" | "ALTERNATE_1_3";

export type CompanySettings = {
  company_name: string;
  company_logo: string;
  company_address: string;
  company_email: string;
  company_phone: string;
  office_start_time: string;
  office_end_time: string;
  late_after_minutes: number;
  early_departure_minutes: number;
  /** Working weekdays (0=Sun…6=Sat). Sunday is always treated as off regardless. */
  weekly_working_days: number[];
  /** Saturday policy. Default: 2nd & 4th Saturday off (alternate Saturday). */
  saturday_off_policy: SaturdayOffPolicy;
  employee_id_prefix: string;
};

const defaults: CompanySettings = {
  company_name: "Ekrocx Technologies",
  company_logo: "",
  company_address: "",
  company_email: "hr@example.com",
  company_phone: "",
  office_start_time: "09:30",
  office_end_time: "18:30",
  late_after_minutes: 15,
  early_departure_minutes: 15,
  // Mon–Sat potentially working; Sunday always off via working-days helper
  weekly_working_days: [1, 2, 3, 4, 5, 6],
  saturday_off_policy: "ALTERNATE_2_4",
  employee_id_prefix: "EMP",
};

export async function getCompanySettings(): Promise<CompanySettings> {
  const rows = await prisma.companySetting.findMany();
  const result = { ...defaults };
  for (const row of rows) {
    const key = row.key as keyof CompanySettings;
    if (key in result) {
      const value = row.value as unknown;
      if (value && typeof value === "object" && "value" in (value as object)) {
        (result as Record<string, unknown>)[key] = (value as { value: unknown }).value;
      } else {
        (result as Record<string, unknown>)[key] = value;
      }
    }
  }
  return result;
}

export async function setCompanySetting(key: string, value: unknown) {
  return prisma.companySetting.upsert({
    where: { key },
    create: { key, value: value as object },
    update: { value: value as object },
  });
}

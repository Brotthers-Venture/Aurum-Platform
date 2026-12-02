/** Treasury's pages on the shared database: payments through Stripe, not the sample invoicing. */
export type TreasuryTab = "overview" | "payments" | "subscriptions" | "prices" | "formations";
export const TREASURY_PAGES: { id: TreasuryTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "payments", label: "Payments" },
  { id: "subscriptions", label: "Subscriptions" },
  { id: "prices", label: "Price list" },
  { id: "formations", label: "Company formations" },
];

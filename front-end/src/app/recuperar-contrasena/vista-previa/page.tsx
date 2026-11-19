import { notFound } from "next/navigation";
import NewPasswordPreview from "@/features/password-recovery/components/NewPasswordPreview";

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <NewPasswordPreview />;
}

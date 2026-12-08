import Dashboard from "@/components/Dashboard";
import { getDashboard } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await getDashboard();
  return <Dashboard initial={initial} />;
}

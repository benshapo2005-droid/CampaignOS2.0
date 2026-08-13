import { getChatGPTUser } from "./chatgpt-auth";
import { SimulationApp } from "./components/SimulationApp";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getChatGPTUser();
  return <SimulationApp initialDisplayName={user?.displayName ?? "Operator"} />;
}

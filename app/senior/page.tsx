import { DemoApp } from "@/components/carebridge/demo-app";
import { getChatGPTUser } from "../chatgpt-auth";

export const dynamic = "force-dynamic";

export default async function Senior() {
  return <DemoApp signedIn={Boolean(await getChatGPTUser())} entryRole="senior" />;
}

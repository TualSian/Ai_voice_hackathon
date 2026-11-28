import { DemoApp } from "@/components/carebridge/demo-app";
import { getChatGPTUser } from "@/app/chatgpt-auth";

export const dynamic = "force-dynamic";

export default async function SeniorRequest({ params }: { params: Promise<{ id: string }> }) {
  return <DemoApp signedIn={Boolean(await getChatGPTUser())} entryRole="senior" requestId={(await params).id} />;
}

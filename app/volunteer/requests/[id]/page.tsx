import { DemoApp } from "@/components/carebridge/demo-app";
import { getChatGPTUser } from "@/app/chatgpt-auth";

export const dynamic = "force-dynamic";

export default async function VolunteerRequest({ params }: { params: Promise<{ id: string }> }) {
  return <DemoApp signedIn={Boolean(await getChatGPTUser())} entryRole="volunteer" requestId={(await params).id} />;
}

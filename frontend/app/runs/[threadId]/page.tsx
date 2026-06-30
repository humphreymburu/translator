import Workbench from "@/app/components/Workbench";

export default function RunPage({ params }: { params: { threadId: string } }) {
  return <Workbench runId={params.threadId} />;
}

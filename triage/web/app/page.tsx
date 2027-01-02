import { Shell } from "@/components/shell";
import { TicketForm } from "@/components/ticket-form";

export default function HomePage() {
  return (
    <Shell title="What did the client say?">
      <TicketForm />
    </Shell>
  );
}

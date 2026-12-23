import { TicketForm } from "@/components/ticket-form";

export default function HomePage() {
  return (
    <div className="max-w-3xl pt-6">
      <h1 className="text-title font-semibold">What did the client say?</h1>
      <p className="mt-2 mb-8 max-w-[60ch] text-ink-soft">
        You get a report to check. Nothing is changed in the app, and nothing is sent to the client.
      </p>
      <TicketForm />
    </div>
  );
}

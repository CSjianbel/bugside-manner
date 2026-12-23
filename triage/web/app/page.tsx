import { Row } from "@/components/row";
import { Split } from "@/components/split";
import { TicketForm } from "@/components/ticket-form";

/** The order of work in docs/plan.md section 8. */
const WHAT_HAPPENS = [
  "Reads the message for who, what, when and where in the app",
  "Finds the person, their records and the requests around that time",
  "Tests several explanations against the evidence",
  "Reports the cause, or the questions to ask the client",
];

export default function HomePage() {
  return (
    <Split title="What did the client say?" panel={<TicketForm />}>
      <p className="mb-10 text-lead font-semibold">You get a report to check.</p>
      <Row title="What happens">
        <ol className="trail trail-ahead">
          {WHAT_HAPPENS.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ol>
      </Row>
      <Row title="Limits">
        <p>Nothing is changed in the app, and nothing is sent to the client.</p>
      </Row>
    </Split>
  );
}

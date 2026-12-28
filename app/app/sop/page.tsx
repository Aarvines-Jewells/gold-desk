import { ackSop } from "@/app/hq";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";

export default async function SopPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser();
  const { saved } = await searchParams;
  const senior = user.role === "owner" || user.role === "manager" || user.role === "area_manager" || user.role === "compliance";
  const [sop] = await query<{ id: number; version: string; title: string }>("select id, version, title from sop_versions order by id desc limit 1");
  const [ack] = sop ? await query("select 1 from sop_acks where user_id = $1 and sop_id = $2", [user.id, sop.id]) : [];
  return (
    <>
      <h1 className="mb-3 text-xl font-bold">What to do</h1>
      {saved && <p className="mb-3 text-sm text-green-800">SOP acknowledgement saved.</p>}
      {sop && (
        <form action={ackSop} className="card mb-4 text-sm">
          <p>Current SOP {sop.version}: {sop.title}. {ack ? "You have acknowledged this version." : "Please acknowledge that you have read it."}</p>
          {!ack && <SubmitButton className="btn mt-2" pendingText="Saving…">I have read this SOP</SubmitButton>}
        </form>
      )}
      <section className="card mb-4 text-sm">
        <h2 className="mb-2 font-semibold">At the counter</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Stop and call the manager if the seller will not say where the gold came from, is in a hurry, or does not care about the price.</li>
          <li>Look for a snapped clasp, fresh cuts, stones just removed, new tags, or a recent hallmark with no bill.</li>
          <li>Many small pieces, a return within 30 days, or a question about how much cash they can take is recorded by the app. Do not try to keep them under Rs 10,000.</li>
          <li>The photo on the ID must be this person. A different name on the bank account stops the payout.</li>
          <li>Under 18, or someone outside pressing them: do not buy.</li>
          <li>Cash only, and they refuse a bank payout in their own name: offer the bank payout or decline.</li>
          <li>Ordinary purchases are melted the same day, in front of the customer.</li>
          <li>If the screen says melt is not available today, call the manager. Do not tell the seller why.</li>
          <li>Say nothing accusatory. Tick the red flags. Note the time for the CCTV. The owner decides whether to call the police.</li>
        </ul>
      </section>
      {senior && (
        <section className="card text-sm">
          <h2 className="mb-2 font-semibold">When the police arrive</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Be polite. Ask for the officer&apos;s name, rank, station, FIR or notice number, and the written request. Call the owner. One person deals with them.</li>
            <li>Do not argue, do not hide a record, and do not contact the seller.</li>
            <li>Search Police enquiries by name, phone, ID or ticket. Export the records pack. Find the CCTV for that time.</li>
            <li>Hand gold over only against a seizure memo that lists weight, purity and bag number. Keep a copy. Record it in the enquiry so the books take it out of stock.</li>
            <li>If it was melted or sent to a refiner, say so and give the lot number. Do not hand over other gold as a substitute without a written order and a call to your lawyer.</li>
            <li>Add the person to the hold list with source Police and the FIR number. Keep the file for at least 8 years, or longer if your CA says so.</li>
          </ol>
        </section>
      )}
    </>
  );
}

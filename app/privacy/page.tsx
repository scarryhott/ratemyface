export default function Privacy() {
  return (
    <main>
      <h1>Privacy Policy</h1>
      <p>Last updated: December 8, 2026.</p>
      <h2>What Rate My Face does</h2>
      <p>Rate My Face provides appearance-related recommendations, persistent account learning, comparisons, and personal progress tools through its website and connected chat experiences.</p>
      <h2>Account and personal data</h2>
      <p>When you sign in, Supabase processes your account email and assigns an account identifier. With your permission, Rate My Face stores preferences, selected observations and analysis summaries, saved recommendations, comparison results, appearance plans, experiments and feedback associated with that account. Saved information can be used in later connected sessions. Rate My Face does not automatically import every ChatGPT conversation.</p>
      <h2>Images and connected services</h2>
      <p>Image analysis in a chat may be performed by ChatGPT. If you explicitly request a backend comparison, image references or supported images may be processed by the comparison service and its AI provider. Image storage requires separate consent where supported. Optional social connections use provider authorization; provider data is not obtained by scraping.</p>
      <h2>Payments and recommendations</h2>
      <p>Stripe processes payments and provides payment and customer identifiers used to maintain purchased-credit records. Rate My Face does not collect your card details. Product recommendations may contain Amazon affiliate links; qualifying purchases may generate an advertising fee.</p>
      <h2>Access and control</h2>
      <p>Sign in at <a href="/account">your Rate My Face account</a> to view saved profile data, correct preferences, review recent history and credits, and download the displayed account snapshot without using credits. The download is limited to recent records and is not a complete data export. Connected experiences may also offer memory deletion; it is not the same as deleting every account or transaction record.</p>
      <h2>Hosting, security and logs</h2>
      <p>The service is hosted on Vercel and uses Supabase for authentication and database storage. Account data is scoped to authenticated users. Infrastructure and security logs may be processed to operate and protect the service. Payment and security records may be retained separately from personal preferences.</p>
      <h2>Changes</h2>
      <p>This policy may be updated as the service changes.</p>
    </main>
  );
}

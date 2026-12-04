import { notFound } from "next/navigation";
import { getProposal, getProposalAsync, listProposals } from "@/lib/proposals";
import { getCurrentSession } from "@/lib/auth";
import { BrandSymbols } from "@/components/Brand";
import Header from "@/components/Header";
import QuoteProvider from "@/components/QuoteProvider";
import Quotation, { Options, TotalBar } from "@/components/Quotation";
import AcceptForm from "@/components/AcceptForm";
import ProposalPreviewBar from "@/components/ProposalPreviewBar";
import { About, Brief, Cover, Drawings, Footer, Journey, Statement, Team, Terms, Views } from "@/components/Sections";

export const dynamic = "force-dynamic";

export function generateStaticParams() { return listProposals().map((slug) => ({ slug })); }

export async function generateMetadata({ params }) {
  const p = await getProposalAsync(params.slug);
  return { title: p ? `ISW Proposal · ${p.client.name} · ${p.project.title}` : "Proposal", robots: { index: false } };
}

export default async function ProposalPage({ params, searchParams }) {
  const data = await getProposalAsync(params.slug);
  if (!data) notFound();
  const isPreview = searchParams?.preview === "1" && Boolean(getCurrentSession());
  if (data.status === "draft" && !isPreview) notFound();
  return (
    <QuoteProvider data={data} isPreview={isPreview}>
      {isPreview && (
        <ProposalPreviewBar
          slug={params.slug}
          initialPageSize={data.pageSizePreference || "A4"}
          initialStatus={data.status || "published"}
          clientEmail={data.client?.email || ""}
        />
      )}
      <BrandSymbols />
      <Header />
      <Cover data={data} />
      <About />
      <Statement />
      <Team data={data} />
      <Brief data={data} />
      <Drawings data={data} />
      <Views data={data} />
      <div id="qwrap">
        <TotalBar />
        <Quotation />
        <Options />
      </div>
      <Terms data={data} />
      <Journey data={data} />
      <AcceptForm />
      <Footer data={data} />
    </QuoteProvider>
  );
}

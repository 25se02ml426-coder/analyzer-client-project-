import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, FileText, ShieldCheck, Layers } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LandingPage() {
  const { user } = useAuth();
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [detailImgFailed, setDetailImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            BriefReady
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#capabilities"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#workflow"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Workflow
            </a>
            <a
              href="#scope-control"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Scope Control
            </a>
            <a
              href="#assistant"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              AI Assistant
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to={user ? '/dashboard' : '/login'}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>{user ? 'Open Workspace' : 'Start Free'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
        <div className="grid lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#1E40AF] tracking-wide mb-3">
              Built for Freelancers &amp; Small Product Teams
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] max-w-2xl [text-wrap:balance]">
              Turn vague client messages into approved project plans.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              Paste a Fiverr message, email thread, or upload a client brief. BriefReady extracts confirmed requirements with exact source quotes, flags missing budgets and contradictions, builds your workflow, and protects your scope when feedback arrives.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to={user ? '/new-project' : '/login'}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>{user ? 'Analyse a Client Request' : 'Sign In & Analyse a Brief'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#capabilities"
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                See How It Works
              </a>
            </div>

            <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-3 gap-6">
              <div>
                <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  1 Input
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Generates brief, gaps &amp; plan
                </div>
              </div>
              <div>
                <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  100%
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Quote-backed requirements
                </div>
              </div>
              <div>
                <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                  v1 → vN
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Auditable scope history
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="w-full rounded-xl overflow-hidden border border-slate-200 bg-white flex flex-col">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/hero_workspace_desk_1797068880234.jpg"
                  alt="Clean architectural studio desk with project blueprints and laptop"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-72 sm:h-96 lg:h-full object-cover"
                />
              ) : (
                <div className="w-full h-72 sm:h-96 lg:h-full bg-gradient-to-br from-slate-100 to-slate-200 flex items-center justify-center p-8">
                  <div className="text-center">
                    <FileText className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                    <p className="text-sm font-medium text-slate-700">
                      BriefReady Studio Workspace
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Section */}
      <section id="capabilities" className="bg-white border-y border-slate-200 py-20">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Built to eliminate guesswork before you commit to a price.
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Every requirement is separated into verified client facts versus AI recommendations, so nothing is invented and nothing gets missed.
            </p>
          </div>

          <div className="mt-12 grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="p-6 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <div className="font-mono text-xs font-semibold text-[#1E40AF] mb-3">01</div>
              <h3 className="text-base font-semibold text-slate-900">
                Requirement Extraction
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Separates confirmed facts with verbatim source evidence from vague requests like &ldquo;modern design&rdquo; or &ldquo;ASAP&rdquo;.
              </p>
            </div>

            <div className="p-6 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <div className="font-mono text-xs font-semibold text-[#1E40AF] mb-3">02</div>
              <h3 className="text-base font-semibold text-slate-900">
                Missing &amp; Contradiction Checks
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Marks absent budgets and deadlines as &ldquo;To be confirmed&rdquo; and flags conflicting client instructions immediately.
              </p>
            </div>

            <div className="p-6 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <div className="font-mono text-xs font-semibold text-[#1E40AF] mb-3">03</div>
              <h3 className="text-base font-semibold text-slate-900">
                Workflow &amp; PDF Briefs
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Generates phased tasks, milestones, dependencies, and a clean downloadable PDF ready for client alignment.
              </p>
            </div>

            <div className="p-6 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <div className="font-mono text-xs font-semibold text-[#1E40AF] mb-3">04</div>
              <h3 className="text-base font-semibold text-slate-900">
                Scope-Protected Feedback
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Compares incoming feedback against approved deliverables, drafts client replies, and logs versioned scope approvals.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow & Scope Control Split */}
      <section id="workflow" className="max-w-7xl mx-auto px-6 py-20">
        <div className="grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5">
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-white">
              {!detailImgFailed ? (
                <img
                  src="/src/assets/images/workflow_blueprint_detail_1797068877233.jpg"
                  alt="Structured project cards and timeline sketch on desk"
                  referrerPolicy="no-referrer"
                  onError={() => setDetailImgFailed(true)}
                  className="w-full aspect-[4/3] object-cover"
                />
              ) : (
                <div className="w-full aspect-[4/3] bg-slate-100 flex items-center justify-center">
                  <Layers className="w-10 h-10 text-slate-400" />
                </div>
              )}
            </div>
          </div>

          <div id="scope-control" className="lg:col-span-7 space-y-6">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              AI automates the documentation. You stay in control of every commitment.
            </h2>
            <p className="text-base text-slate-600 leading-relaxed">
              BriefReady never auto-accepts new features or modifies agreed project terms. Every feedback item is analyzed against your approved scope version and held for your explicit sign-off.
            </p>
            <div className="space-y-4 pt-2">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Upload PDF, DOCX, TXT, or paste raw messages
                  </div>
                  <p className="text-sm text-slate-600">
                    Works directly with Fiverr briefs, client emails, and requirements documents.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#1E40AF] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Access-controlled Client Feedback Links
                  </div>
                  <p className="text-sm text-slate-600">
                    Share a passcode-protected portal link so clients submit structured feedback directly into your review queue.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* AI Assistant Section */}
      <section id="assistant" className="bg-[#0F172A] text-white py-20">
        <div className="max-w-7xl mx-auto px-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-10">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight [text-wrap:balance]">
              A project assistant that understands your actual scope and navigates for you.
            </h2>
            <p className="mt-3 text-base text-slate-300 leading-relaxed">
              Ask &ldquo;What information is missing?&rdquo;, &ldquo;Open the bakery project&rdquo;, &ldquo;Compare this feedback with original requirements&rdquo;, or &ldquo;Generate project PDF&rdquo; from anywhere inside the workspace.
            </p>
          </div>
          <Link
            to={user ? '/dashboard' : '/login'}
            className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-medium text-slate-900 bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>{user ? 'Go to Dashboard' : 'Get Started with BriefReady'}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span className="font-medium text-slate-700">BriefReady</span>
          <span>AI Project Understanding &amp; Scope Management Platform</span>
        </div>
      </footer>
    </div>
  );
}

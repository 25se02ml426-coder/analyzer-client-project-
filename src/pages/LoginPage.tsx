import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { user, authReady, signingIn, authError, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (authReady && user) {
      navigate('/dashboard', { replace: true });
    }
  }, [authReady, user, navigate]);

  const handleGoogleAuth = async () => {
    try {
      await loginWithGoogle();
      navigate('/dashboard', { replace: true });
    } catch {
      // Error surfaced via authError
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center px-6 py-12">
      <div className="max-w-md w-full mx-auto">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-8"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to BriefReady
        </Link>

        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <div className="font-display text-2xl font-bold text-slate-900">
            Sign in or create your workspace
          </div>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Use your Google account to register or sign in to BriefReady. Your projects, requirement analyses, scope versions, and feedback history stay strictly private to your account.
          </p>

          {authError && (
            <div className="mt-5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleAuth}
            disabled={signingIn || !authReady}
            className="mt-6 w-full inline-flex items-center justify-center gap-3 px-4 py-3 text-sm font-medium text-white bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
            )}
            <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#1E40AF] shrink-0 mt-0.5" />
            <span>
              First-time users are registered automatically. Project access is verified on every request.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

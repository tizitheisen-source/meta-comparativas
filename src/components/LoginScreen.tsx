import { FormEvent, useState } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import { CorporateRole, UserSession } from '../types';
import {
  CORPORATE_ROLES,
  isBasicEmailValid,
  isMetaCorporateEmail,
  normalizeEmail,
} from '../utils/format';
import { loginWithEmailAndRole } from '../data/authClient';
import { MetaLogo } from './MetaLogo';

interface LoginScreenProps {
  onLoginSuccess: (session: UserSession) => void;
}

const LOGIN_IMAGE_URL = '/src/assets/images/meta_corporate_login_1798464028561.jpg';

export function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const [emailInput, setEmailInput] = useState('');
  const [selectedRole, setSelectedRole] = useState<CorporateRole | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeEmail(emailInput);

    if (!normalized || !isBasicEmailValid(normalized)) {
      setError('Ingresá un correo electrónico válido.');
      return;
    }

    if (!isMetaCorporateEmail(normalized)) {
      setError('Ingresá un correo corporativo con dominio @meta.com.ar.');
      return;
    }

    if (!selectedRole) {
      setError('Seleccioná tu rol corporativo antes de continuar.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const session = await loginWithEmailAndRole(normalized, selectedRole);
      onLoginSuccess(session);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar sesión. Intentá nuevamente.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F0F4F8] flex items-stretch">
      {/* Left corporate visual panel (desktop) */}
      <div className="hidden lg:flex lg:w-[46%] xl:w-[48%] relative overflow-hidden bg-[#162C56]">
        {!imageFailed ? (
          <img
            src={LOGIN_IMAGE_URL}
            alt="Arquitectura corporativa de Droguería META"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="w-full h-full object-cover opacity-50"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#162C56] via-[#0B4F8A] to-[#0070B8]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F1E3D]/95 via-[#162C56]/75 to-[#0B4F8A]/55" />

        <div className="absolute inset-0 flex flex-col justify-between p-12 text-white">
          <MetaLogo inverted />

          <div className="max-w-md space-y-5">
            <div className="w-12 h-1 rounded-full bg-[#82C31A]" />
            <h1 className="text-3xl xl:text-4xl font-extrabold leading-tight tracking-tight [text-wrap:balance]">
              Inteligencia comercial para licitaciones de medicamentos.
            </h1>
            <p className="text-[15px] leading-relaxed text-white/80">
              Análisis ejecutivo de adjudicaciones, rentabilidades, competencia y gestión de costos
              ante laboratorios para el equipo de Droguería META.
            </p>
            <div className="pt-4 border-t border-white/15 flex items-center gap-4 text-[11px] font-mono uppercase tracking-[0.08em] text-white/70">
              <span>Acceso corporativo</span>
              <span aria-hidden="true" className="text-[#82C31A]">·</span>
              <span>@meta.com.ar</span>
              <span aria-hidden="true" className="text-[#82C31A]">·</span>
              <span>Confidencial</span>
            </div>
          </div>

          <p className="text-xs text-white/65">
            © {new Date().getFullYear()} Droguería META · Uso exclusivo interno
          </p>
        </div>
      </div>

      {/* Right login form panel */}
      <div className="flex-1 flex flex-col justify-center items-center px-6 py-12 lg:px-14">
        <div className="w-full max-w-[440px]">
          <div className="lg:hidden mb-8">
            <MetaLogo />
          </div>

          <div className="bg-white border border-[#D8E2EC] border-t-[3px] border-t-[#0070B8] rounded-xl p-8 shadow-xs">
            <div className="mb-6">
              <h2 className="text-2xl font-extrabold text-[#162C56] tracking-tight">
                Iniciar sesión
              </h2>
              <p className="text-sm text-[#566885] mt-1.5 leading-relaxed">
                Ingresá con tu correo corporativo y seleccioná tu rol para acceder al panel.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-semibold text-[#162C56] mb-1.5"
                >
                  Correo corporativo
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-[#566885] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={emailInput}
                    disabled={loading}
                    onChange={(e) => {
                      setEmailInput(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="nombre@meta.com.ar"
                    className="w-full h-11 pl-10 pr-3.5 text-sm bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] placeholder:text-[#566885]/60 focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-role"
                  className="block text-sm font-semibold text-[#162C56] mb-1.5"
                >
                  Rol corporativo
                </label>
                <select
                  id="login-role"
                  value={selectedRole}
                  disabled={loading}
                  onChange={(e) => {
                    setSelectedRole(e.target.value as CorporateRole | '');
                    if (error) setError(null);
                  }}
                  className="w-full h-11 px-3.5 text-sm bg-[#FAFCFE] border border-[#D8E2EC] rounded-lg text-[#162C56] focus:outline-none focus:ring-2 focus:ring-[#0070B8]/25 focus:border-[#0070B8] transition-colors"
                >
                  <option value="">Seleccioná tu rol...</option>
                  {CORPORATE_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>

              {error && (
                <div
                  role="alert"
                  className="text-sm text-[#D9383A] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5 leading-snug"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 mt-2 bg-[#162C56] hover:bg-[#0B4F8A] disabled:opacity-60 text-white text-sm font-bold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0070B8]"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{loading ? 'Ingresando...' : 'Ingresar'}</span>
              </button>
            </form>
          </div>

          <p className="mt-5 text-xs text-[#566885] text-center leading-relaxed">
            Bases vigentes sincronizadas en el servidor compartido para todos los usuarios{' '}
            <strong className="font-semibold text-[#162C56]">@meta.com.ar</strong>.
          </p>
        </div>
      </div>
    </div>
  );
}

import { formatDateAR } from '../utils/format';

interface PrintHeaderProps {
  titulo: string;
  cliente?: string;
  origen?: string;
  periodo: string;
  rentabilidad?: string;
  subtitulo?: string;
  esConfidencialExterno?: boolean;
}

export function PrintHeader({
  titulo,
  cliente,
  origen,
  periodo,
  rentabilidad,
  subtitulo,
  esConfidencialExterno = false,
}: PrintHeaderProps) {
  return (
    <div className="print-only-block mb-5 pb-3 border-b-2 border-[#162C56]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[11pt] font-bold tracking-tight text-[#162C56]">
            META Comparativas
          </div>
          <div className="text-[14pt] font-semibold text-[#162C56] mt-0.5">{titulo}</div>
          {subtitulo && <div className="text-[8.5pt] text-slate-600 mt-0.5">{subtitulo}</div>}
        </div>
        <div className="text-right text-[8pt] text-slate-700 leading-snug shrink-0">
          {!esConfidencialExterno && origen && (
            <div>
              <strong>Origen:</strong> {origen}
            </div>
          )}
          {!esConfidencialExterno && cliente && (
            <div>
              <strong>Cliente:</strong> {cliente}
            </div>
          )}
          <div>
            <strong>Período:</strong> {periodo}
          </div>
          {!esConfidencialExterno && rentabilidad && (
            <div>
              <strong>Rentabilidad mín.:</strong> {rentabilidad}
            </div>
          )}
          <div>
            <strong>Emisión:</strong> {formatDateAR(new Date())}
          </div>
        </div>
      </div>
    </div>
  );
}

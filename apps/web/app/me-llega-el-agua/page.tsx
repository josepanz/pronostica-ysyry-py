import type { Metadata } from 'next';
import { CitizenView } from '@/components/CitizenView';

export const metadata: Metadata = {
  title: '¿Me llega el agua?',
  description: 'Estimación experimental y no oficial: ¿el agua del río Paraguay llegaría a tu casa en los próximos días?',
};

export default function MeLlegaElAgua() {
  return (
    <>
      <h1>¿Me llega el agua?</h1>
      <p className="lead">
        Elegí tu lugar y una fecha de hoy a 2 semanas. Te contamos, en palabras simples, si el agua del río Paraguay podría llegar. Es una estimación de referencia, no un aviso oficial.
      </p>
      <CitizenView />
    </>
  );
}

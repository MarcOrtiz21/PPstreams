import { useEffect, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import { watchFullscreenOrientation } from '../lib/fullscreenOrientation';

export default function SampleLive() {
  const ref = useRef(null);
  const surface = useRef(null);
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    const video = ref.current;
    const canvas = surface.current;
    const ctx = canvas.getContext('2d');
    const control = new AbortController();
    const start = performance.now();
    const colours = ['#d7dbe0', '#e3b03c', '#30bcb6', '#409360', '#a35483', '#dc5a42', '#475fc3'];
    const draw = () => {
      const elapsed = (performance.now() - start) / 1000;
      ctx.fillStyle = '#11131a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      colours.forEach((value, i) => { ctx.fillStyle = value; ctx.fillRect(i * 160, 0, 160, 300); });
      ctx.fillStyle = '#ffc44d';
      ctx.fillRect(0, 300, 1120 * ((elapsed % 10) / 10), 8);
      ctx.font = 'bold 42px system-ui';
      ctx.fillText('DEMO  /  SEÑAL LOCAL', 56, 412);
      ctx.fillStyle = '#f2f1ef';
      ctx.font = 'bold 76px monospace';
      ctx.fillText(new Date(elapsed * 1000).toISOString().slice(11, 19), 56, 520);
    };
    draw();
    const timer = setInterval(draw, 100);
    let sample;
    try {
      sample = canvas.captureStream(10);
      video.srcObject = sample;
      video.hidden = false;
      canvas.hidden = true;
      video.play().catch(() => { /* An explicit Play gesture is available. */ });
      watchFullscreenOrientation(video, control.signal);
    } catch {
      video.hidden = true;
      canvas.hidden = false;
    }
    return () => {
      control.abort();
      clearInterval(timer);
      sample?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    };
  }, []);

  useEffect(() => {
    if (!recovering) return;
    const timer = setTimeout(() => setRecovering(false), 2000);
    return () => clearTimeout(timer);
  }, [recovering]);

  return (
    <main className="mx-auto max-w-[1480px] px-4 pt-36 lg:px-12 lg:pt-28">
      <h1 className="mb-5 text-3xl font-bold text-white">Directos de prueba</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="relative overflow-hidden rounded-xl border border-white/10 bg-black">
          <canvas ref={surface} width="1120" height="630" className="aspect-video w-full" aria-label="Señal sintética en el dispositivo"/>
          <video ref={ref} controls muted playsInline autoPlay className="aspect-video w-full" aria-label="Vídeo de prueba generado en este dispositivo" />
          {recovering && <p role="status" className="absolute left-3 top-3 rounded-lg bg-black/90 px-4 py-2 text-sm text-white">Reconectando · Simulación de 2 s</p>}
        </section>
        <aside className="rounded-xl border border-white/10 bg-neutral-900 p-5">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#ffc44d]"><Radio size={20}/> DEMO · Sin emisión</h2>
          <p className="my-4 text-sm leading-6 text-gray-300">La señal se genera localmente. Esta muestra no usa cuentas, servidores de vídeo ni Chromecast.</p>
          <button type="button" disabled={recovering} onClick={() => setRecovering(true)} className="rounded-lg bg-[#e5a00d] px-4 py-3 font-bold text-black disabled:opacity-70">Simular reconexión</button>
        </aside>
      </div>
    </main>
  );
}

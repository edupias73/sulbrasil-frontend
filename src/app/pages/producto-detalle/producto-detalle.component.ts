import { Component, EventEmitter, Input, Output, signal, OnInit } from '@angular/core';
import { Produto } from '../../models/produto.model';
import { CarritoService } from '../../services/carrito.service';
import { environment } from '../../../environments/environment';

type TabActiva = 'aplicaciones' | 'codigos';

@Component({
  selector: 'app-producto-detalle',
  standalone: true,
  templateUrl: './producto-detalle.component.html',
})
export class ProductoDetalleComponent implements OnInit {
  @Input({ required: true }) produto!: Produto;
  @Output() cerrar = new EventEmitter<void>();
  @Output() agregado = new EventEmitter<void>();

  readonly tabActiva = signal<TabActiva>('aplicaciones');
  readonly fotoAtual = signal<string | null>(null);
  readonly zoomAbierto = signal(false);
  readonly codigoCopiado = signal<string | null>(null);
  readonly fotoConErro = signal(false);

  constructor(readonly carrito: CarritoService) {}

  get galeriaCompletas(): string[] {
    const base = environment.apiUrl.replace('/api/produtos/buscar', '');
    const bruto =
      this.produto.galeria && this.produto.galeria.length > 0
        ? this.produto.galeria
        : this.produto.urlImagen
          ? [this.produto.urlImagen]
          : [];

    const unicas: string[] = [];
    for (const u of bruto) {
      if (!u || !u.trim()) continue;
      const full = u.startsWith('http') || u.startsWith('blob:') || u.startsWith('data:') ? u : base + u;
      if (!unicas.includes(full)) unicas.push(full);
    }
    return unicas;
  }

  ngOnInit(): void {
    const galeria = this.galeriaCompletas;
    if (galeria.length > 0) {
      this.fotoAtual.set(galeria[0]);
    }
  }

  mudarFoto(url: string): void {
    this.fotoConErro.set(false);
    this.fotoAtual.set(url);
  }

  seleccionarTab(tab: TabActiva): void {
    this.tabActiva.set(tab);
  }

  copiarCodigo(codigo: string): void {
    if (!codigo) return;
    void navigator.clipboard?.writeText(codigo);
    this.codigoCopiado.set(codigo);
    setTimeout(() => {
      if (this.codigoCopiado() === codigo) this.codigoCopiado.set(null);
    }, 1800);
  }

  formatearAnos(anoInicio?: number | null, anoFim?: number | null): string {
    if (anoInicio && anoFim) return `${anoInicio} – ${anoFim}`;
    if (anoInicio) return `Desde ${anoInicio}`;
    if (anoFim) return `Hasta ${anoFim}`;
    return '—';
  }

  anadirAlCarrito(): void {
    this.carrito.agregar(this.produto);
    this.agregado.emit();
  }

  cerrarModal(): void {
    this.cerrar.emit();
  }
}

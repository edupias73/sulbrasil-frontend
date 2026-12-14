import { Component, OnDestroy, OnInit, effect, inject, signal, computed } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { SECCIONES_CATALOGO, obtenerSeccion } from '../../config/secciones.config';
import { environment } from '../../../environments/environment';
import { Produto } from '../../models/produto.model';
import { CarritoService } from '../../services/carrito.service';
import { CatalogoContenidoService } from '../../services/catalogo-contenido.service';
import { ProdutoService } from '../../services/produto.service';
import { ProductoDetalleComponent } from '../producto-detalle/producto-detalle.component';

type Ordenacao = 'relevancia' | 'menor-preco' | 'maior-preco' | 'nome';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [ReactiveFormsModule, ProductoDetalleComponent],
  templateUrl: './home.component.html',
})
export class HomeComponent implements OnInit, OnDestroy {
  private readonly produtoService = inject(ProdutoService);
  private readonly contenidoService = inject(CatalogoContenidoService);

  readonly carrito = inject(CarritoService);
  readonly secciones = SECCIONES_CATALOGO;
  readonly nombreTienda = environment.nombreTienda;
  readonly whatsappNumero = environment.whatsappNumero;

  readonly busqueda = new FormControl('', { nonNullable: true });
  readonly productos = signal<Produto[]>([]);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly produtoSeleccionado = signal<Produto | null>(null);
  readonly carritoAbierto = signal(false);
  readonly mensajeExito = signal<string | null>(null);
  readonly seccionActiva = signal<string | null>(null);
  readonly ordenacao = signal<Ordenacao>('relevancia');
  readonly imagensComErro = signal<Record<number, boolean>>({});

  readonly banners = computed(() => this.contenidoService.obtenerBanners());
  readonly slideActivo = signal(0);
  readonly carouselPausado = signal(false);
  private carouselInterval: ReturnType<typeof setInterval> | null = null;
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;

  readonly productosOrdenados = computed(() => {
    const lista = [...this.productos()];
    const ord = this.ordenacao();
    if (ord === 'menor-preco') return lista.sort((a, b) => (a.preco ?? 0) - (b.preco ?? 0));
    if (ord === 'maior-preco') return lista.sort((a, b) => (b.preco ?? 0) - (a.preco ?? 0));
    if (ord === 'nome') return lista.sort((a, b) => a.nomePeca.localeCompare(b.nomePeca, 'es'));
    return lista;
  });

  readonly skeletons = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  constructor() {
    effect(() => {
      const bloquear = this.carritoAbierto() || this.produtoSeleccionado() !== null;
      document.body.style.overflow = bloquear ? 'hidden' : '';
    });

    this.busqueda.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((termo) => {
        this.executarBusca(termo, this.seccionActiva());
      });
  }

  ngOnInit(): void {
    void this.contenidoService.cargar();

    this.carouselInterval = setInterval(() => {
      const total = this.banners().length;
      if (total > 1 && !this.carouselPausado()) {
        this.slideActivo.update((v) => (v + 1) % total);
      }
    }, 5500);
  }

  ngOnDestroy(): void {
    document.body.style.overflow = '';
    if (this.carouselInterval) clearInterval(this.carouselInterval);
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
  }

  executarBusca(termo: string, categoria: string | null): void {
    const t = termo.trim();

    if (t.length < 2 && !categoria) {
      this.productos.set([]);
      this.cargando.set(false);
      this.error.set(null);
      return;
    }

    setTimeout(() => {
      this.cargando.set(true);
      this.error.set(null);

      this.produtoService.buscar(t, categoria).subscribe({
        next: (lista) => {
          this.productos.set(lista);
          this.imagensComErro.set({});
          this.cargando.set(false);
        },
        error: () => {
          this.error.set('No se pudo conectar con el catálogo. Intente nuevamente.');
          this.productos.set([]);
          this.cargando.set(false);
        },
      });
    }, 0);
  }

  reintentarBusca(): void {
    this.executarBusca(this.busqueda.value, this.seccionActiva());
  }

  seleccionarSeccion(id: string | null): void {
    this.seccionActiva.set(id);
    this.executarBusca(this.busqueda.value, id);
    if (id) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  limpiarFiltros(): void {
    this.seccionActiva.set(null);
    this.busqueda.setValue('');
    this.ordenacao.set('relevancia');
    this.productos.set([]);
    this.error.set(null);
  }

  cambiarOrdenacao(valor: string): void {
    this.ordenacao.set(valor as Ordenacao);
  }

  mudarSlide(index: number): void {
    this.slideActivo.set(index);
  }

  anteriorSlide(): void {
    const total = this.banners().length;
    if (total <= 1) return;
    this.slideActivo.update((v) => (v - 1 + total) % total);
  }

  siguienteSlide(): void {
    const total = this.banners().length;
    if (total <= 1) return;
    this.slideActivo.update((v) => (v + 1) % total);
  }

  seccionActual() {
    return obtenerSeccion(this.seccionActiva());
  }

  abrirDetalle(p: Produto): void {
    this.produtoSeleccionado.set(p);
  }

  cerrarDetalle(): void {
    this.produtoSeleccionado.set(null);
  }

  onAgregadoAlCarrito(): void {
    this.mensajeExito.set('¡Repuesto añadido a tu lista de pedido!');
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => this.mensajeExito.set(null), 2600);
  }

  toggleCarrito(): void {
    this.carritoAbierto.update((v) => !v);
  }

  cerrarCarrito(): void {
    this.carritoAbierto.set(false);
  }

  enviarWhatsApp(): void {
    this.carrito.enviarPedidoWhatsApp(this.whatsappNumero);
  }

  formatearPrecio(v: number): string {
    return this.carrito.formatearPrecio(v);
  }

  marcarErroImagem(produtoId: number): void {
    this.imagensComErro.update((map) => ({ ...map, [produtoId]: true }));
  }

  imagenProducto(p: Produto): string | null {
    if (this.imagensComErro()[p.id]) return null;
    const url = p.urlImagen || (p.galeria && p.galeria.length > 0 ? p.galeria[0] : null);
    if (!url) return null;
    return this.construirUrl(url);
  }

  mostrarEstadoVacio(): boolean {
    return this.busqueda.value.trim().length < 2 && !this.seccionActiva();
  }

  mostrarSinResultados(): boolean {
    return !this.cargando() && this.productos().length === 0 && !this.error() && !this.mostrarEstadoVacio();
  }

  construirUrl(url: string | undefined): string {
    if (!url) return '';
    if (url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:')) return url;
    const baseUrl = environment.apiUrl.replace('/api/produtos/buscar', '');
    return baseUrl + url;
  }
}

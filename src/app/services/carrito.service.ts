import { Injectable, computed, signal } from '@angular/core';
import { ItemCarrito, Produto } from '../models/produto.model';

const STORAGE_KEY = 'sulbrasil_carrito_v1';

@Injectable({ providedIn: 'root' })
export class CarritoService {
  private readonly items = signal<ItemCarrito[]>(this.cargarDesdeStorage());

  readonly itemsCarrito = this.items.asReadonly();

  readonly cantidadItems = computed(() =>
    this.items().reduce((total, item) => total + item.cantidad, 0),
  );

  readonly totalPrecio = computed(() =>
    this.items().reduce((total, item) => total + item.produto.preco * item.cantidad, 0),
  );

  private cargarDesdeStorage(): ItemCarrito[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private guardarEnStorage(lista: ItemCarrito[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
    } catch {
      // Ignora erro de quota ou modo privado
    }
  }

  agregar(produto: Produto, cantidad = 1): void {
    this.items.update((lista) => {
      const indice = lista.findIndex((item) => item.produto.id === produto.id);
      let resultado: ItemCarrito[];

      if (indice >= 0) {
        const actualizada = [...lista];
        actualizada[indice] = {
          ...actualizada[indice],
          cantidad: actualizada[indice].cantidad + cantidad,
        };
        resultado = actualizada;
      } else {
        resultado = [...lista, { produto, cantidad }];
      }

      this.guardarEnStorage(resultado);
      return resultado;
    });
  }

  remover(produtoId: number): void {
    this.items.update((lista) => {
      const resultado = lista.filter((item) => item.produto.id !== produtoId);
      this.guardarEnStorage(resultado);
      return resultado;
    });
  }

  actualizarCantidad(produtoId: number, cantidad: number): void {
    if (cantidad <= 0) {
      this.remover(produtoId);
      return;
    }

    this.items.update((lista) => {
      const resultado = lista.map((item) =>
        item.produto.id === produtoId ? { ...item, cantidad } : item,
      );
      this.guardarEnStorage(resultado);
      return resultado;
    });
  }

  vaciar(): void {
    this.items.set([]);
    this.guardarEnStorage([]);
  }

  enviarPedidoWhatsApp(numero: string): void {
    const items = this.items();
    if (items.length === 0) return;

    const lineas = items.map(
      (item) => `- ${item.cantidad}x ${item.produto.nomePeca} (Cód: ${item.produto.codigoInterno})`
    );
    
    // Mensagem de Orçamento
    const texto = `¡Hola! Me gustaría solicitar un presupuesto para los siguientes repuestos:\n\n${lineas.join('\n')}`;
    
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
    window.open(url, '_blank');
  }

  formatearPrecio(valor: number): string {
    return Math.round(valor).toLocaleString('es-PY');
  }
}

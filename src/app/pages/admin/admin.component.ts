import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { SECCIONES_CATALOGO } from '../../config/secciones.config';
import { AdminAuthService } from '../../services/admin-auth.service';
import { AdminContenidoService } from '../../services/admin-contenido.service';
import { CatalogoContenidoService, BannerCarousel } from '../../services/catalogo-contenido.service';
import { ProdutoService } from '../../services/produto.service';
import { CarritoService } from '../../services/carrito.service';
import { environment } from '../../../environments/environment';
import { Produto, AplicacaoVeiculo, CodigoCruzado } from '../../models/produto.model';

type TabAdmin = 'gestion' | 'csv' | 'banners';

interface FotoGaleriaItem {
  url: string;
  file?: File;
  isNew: boolean;
}

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './admin.component.html',
})
export class AdminComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AdminAuthService);
  private readonly adminApi = inject(AdminContenidoService);
  private readonly catalogo = inject(CatalogoContenidoService);
  private readonly produtoService = inject(ProdutoService);
  private readonly http = inject(HttpClient);
  readonly carrito = inject(CarritoService);

  readonly secciones = SECCIONES_CATALOGO;
  readonly autenticado = signal(false);
  readonly tab = signal<TabAdmin>('gestion');
  readonly guardando = signal(false);
  readonly buscandoAdmin = signal(false);
  readonly estadoProgreso = signal<string | null>(null);
  readonly mensaje = signal<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  readonly banners = signal<BannerCarousel[]>([]);
  readonly modoEdicion = signal(false);

  readonly pinInput = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly buscaAdmin = new FormControl('', { nonNullable: true });
  readonly produtosBuscados = signal<Produto[]>([]);

  // Formulário Unificado
  readonly manualCodigo = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(50)],
  });
  readonly manualNombre = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(255)],
  });
  readonly manualMarca = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(100)],
  });
  readonly manualCategoria = new FormControl('alternadores', { nonNullable: true });
  readonly manualPreco = new FormControl<number | null>(null, {
    validators: [Validators.required, Validators.min(0)],
  });
  readonly manualEstoque = new FormControl<number>(1, {
    nonNullable: true,
    validators: [Validators.min(0)],
  });
  readonly descripcionProducto = new FormControl('', { nonNullable: true });
  readonly aplicacoes = signal<AplicacaoVeiculo[]>([]);
  readonly codigosOem = signal<CodigoCruzado[]>([]);
  readonly galeriaAdmin = signal<FotoGaleriaItem[]>([]);

  // Colagem em lote (OEM e Aplicações)
  readonly mostrarLoteOem = signal(false);
  readonly marcaLoteOem = new FormControl('OEM', { nonNullable: true });
  readonly textoLoteOem = new FormControl('', { nonNullable: true });

  readonly mostrarLoteAplicacoes = signal(false);
  readonly montadoraLote = new FormControl('', { nonNullable: true });
  readonly textoLoteAplicacoes = new FormControl('', { nonNullable: true });

  previewProducto: string | null = null;
  archivoCsv: File | null = null;

  ngOnInit(): void {
    if (this.auth.estaAutenticado()) {
      this.autenticado.set(true);
      void this.catalogo.cargar();
    }
  }

  ngOnDestroy(): void {
    this.revocarPreviewsLocales();
  }

  async ingresar(): Promise<void> {
    const pin = this.pinInput.value.trim();
    if (!pin) return;
    this.mensaje.set(null);
    try {
      const valido = await firstValueFrom(this.adminApi.verificarPin(pin));
      if (!valido) {
        this.mensaje.set({ tipo: 'error', texto: 'PIN incorrecto.' });
        return;
      }
      this.auth.guardarPin(pin);
      this.autenticado.set(true);
      void this.catalogo.cargar();
    } catch (err) {
      this.mensaje.set({ tipo: 'error', texto: this.extraerMensajeError(err, 'No se pudo conectar con el servidor.') });
    }
  }

  salir(): void {
    this.auth.cerrarSesion();
    this.autenticado.set(false);
    this.pinInput.reset();
  }

  cambiarTab(t: TabAdmin): void {
    this.tab.set(t);
    this.mensaje.set(null);
    if (t === 'banners') void this.cargarBanners();
  }

  // ==========================================
  // GESTÃO UNIFICADA (CRIAR / EDITAR / EXCLUIR)
  // ==========================================
  async buscarProdutoVisual(): Promise<void> {
    const termo = this.buscaAdmin.value.trim();
    if (termo.length < 2) {
      this.mensaje.set({ tipo: 'error', texto: 'Escriba al menos 2 caracteres para buscar.' });
      return;
    }
    this.buscandoAdmin.set(true);
    this.mensaje.set(null);
    try {
      const res = await firstValueFrom(this.produtoService.buscar(termo, null));
      this.produtosBuscados.set(res);
      if (res.length === 0) {
        this.mensaje.set({ tipo: 'error', texto: 'No se encontraron repuestos para esa búsqueda.' });
      }
    } catch (err) {
      this.mensaje.set({ tipo: 'error', texto: this.extraerMensajeError(err, 'Error al buscar repuestos.') });
    } finally {
      this.buscandoAdmin.set(false);
    }
  }

  limpiarBusquedaAdmin(): void {
    this.buscaAdmin.reset();
    this.produtosBuscados.set([]);
  }

  async onArchivoProducto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = input.files;
    if (!files || files.length === 0) return;

    this.mensaje.set(null);
    const novos: FotoGaleriaItem[] = [];

    for (const rawFile of Array.from(files)) {
      if (!rawFile.type.startsWith('image/') && !/\.(jpe?g|jfif|png|webp|gif)$/i.test(rawFile.name)) {
        this.mensaje.set({ tipo: 'error', texto: `Archivo no soportado: ${rawFile.name}. Use JPG, PNG o WEBP.` });
        continue;
      }
      const optimizado = await this.otimizarImagem(rawFile);
      novos.push({
        url: URL.createObjectURL(optimizado),
        file: optimizado,
        isNew: true,
      });
    }

    // Reseta o input para permitir selecionar o mesmo arquivo novamente se necessário
    input.value = '';

    if (novos.length > 0) {
      this.galeriaAdmin.update((g) => [...g, ...novos]);
      this.atualizarPreviewPrincipal();
    }
  }

  definirComoPrincipal(index: number): void {
    if (index <= 0) return;
    this.galeriaAdmin.update((g) => {
      const copia = [...g];
      const [escolhida] = copia.splice(index, 1);
      return [escolhida, ...copia];
    });
    this.atualizarPreviewPrincipal();
  }

  removerFotoGaleria(index: number): void {
    const atual = this.galeriaAdmin();
    const alvo = atual[index];
    if (alvo?.isNew && alvo.url.startsWith('blob:')) {
      URL.revokeObjectURL(alvo.url);
    }
    this.galeriaAdmin.update((g) => g.filter((_, i) => i !== index));
    this.atualizarPreviewPrincipal();
  }

  private atualizarPreviewPrincipal(): void {
    const lista = this.galeriaAdmin();
    this.previewProducto = lista.length > 0 ? this.construirUrl(lista[0].url) : null;
  }

  private revocarPreviewsLocales(): void {
    for (const item of this.galeriaAdmin()) {
      if (item.isNew && item.url.startsWith('blob:')) {
        URL.revokeObjectURL(item.url);
      }
    }
  }

  /**
   * Converte e redimensiona imagens no navegador (máx 1200px, JPEG 0.85)
   * para evitar erros de formato (.jfif / fotos pesadas de celular) e acelerar o catálogo.
   */
  private async otimizarImagem(file: File): Promise<File> {
    if (file.type === 'image/gif') return file;

    return new Promise((resolve) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const maxDim = 1200;
        let { width, height } = img;

        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(file);
          return;
        }

        // Fundo branco para PNGs transparentes convertidos para JPEG, mantendo transparência se for PNG pequeno
        const manterPng = file.type === 'image/png' && file.size < 800 * 1024;
        const mimeSaida = manterPng ? 'image/png' : 'image/jpeg';
        const extSaida = manterPng ? '.png' : '.jpg';

        if (!manterPng) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
        }

        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'foto';
            resolve(new File([blob], baseName + extSaida, { type: mimeSaida }));
          },
          mimeSaida,
          0.85,
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };

      img.src = objectUrl;
    });
  }

  construirUrl(url: string | null | undefined): string {
    if (!url) return '';
    if (url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:')) return url;
    return environment.apiUrl.replace('/api/produtos/buscar', '') + url;
  }

  private extrairCaminhoRelativo(url: string): string {
    const base = environment.apiUrl.replace('/api/produtos/buscar', '');
    if (url.startsWith(base)) {
      return url.slice(base.length);
    }
    return url;
  }

  async selecionarParaEditar(p: Produto): Promise<void> {
    this.revocarPreviewsLocales();
    this.modoEdicion.set(true);
    this.produtosBuscados.set([]);
    this.mensaje.set(null);

    this.manualCodigo.setValue(p.codigoInterno);
    this.manualCodigo.disable();
    this.manualNombre.setValue(p.nomePeca);
    this.manualMarca.setValue(p.marcaPrincipal || '');
    this.manualPreco.setValue(p.preco);
    this.manualEstoque.setValue(p.quantidadeEstoque ?? 0);
    this.manualCategoria.setValue(p.categoria || 'alternadores');

    this.aplicacoes.set(p.aplicacoesVeiculo ? JSON.parse(JSON.stringify(p.aplicacoesVeiculo)) : []);
    this.codigosOem.set(p.codigosCruzados ? JSON.parse(JSON.stringify(p.codigosCruzados)) : []);

    let prodJson: { descripcion?: string; imagen?: string; imagenes?: string[] } | undefined;
    try {
      const contenido = await firstValueFrom(this.adminApi.obtenerContenido());
      prodJson = contenido.productos[p.codigoInterno.trim().toUpperCase()] ?? contenido.productos[p.codigoInterno];
    } catch {
      // Continua usando os dados já carregados do MySQL
    }

    this.descripcionProducto.setValue(p.descripcion || prodJson?.descripcion || '');

    const urlList: FotoGaleriaItem[] = [];
    const adicionados = new Set<string>();
    const addUnico = (rawUrl?: string | null) => {
      if (!rawUrl || !rawUrl.trim()) return;
      const rel = this.extrairCaminhoRelativo(rawUrl.trim());
      if (!adicionados.has(rel)) {
        adicionados.add(rel);
        urlList.push({ url: rel, isNew: false });
      }
    };

    if (p.galeria && p.galeria.length > 0) {
      p.galeria.forEach((img) => addUnico(img));
    } else if (p.urlImagen) {
      addUnico(p.urlImagen);
    } else if (prodJson?.imagenes && prodJson.imagenes.length > 0) {
      prodJson.imagenes.forEach((img) => addUnico(img));
    } else if (prodJson?.imagen) {
      addUnico(prodJson.imagen);
    }

    this.galeriaAdmin.set(urlList);
    this.atualizarPreviewPrincipal();
  }

  cancelarEdicion(): void {
    this.revocarPreviewsLocales();
    this.modoEdicion.set(false);
    this.manualCodigo.enable();
    this.manualCodigo.reset('');
    this.manualNombre.reset('');
    this.manualMarca.reset('');
    this.manualPreco.reset(null);
    this.manualEstoque.setValue(1);
    this.descripcionProducto.reset('');

    this.previewProducto = null;
    this.produtosBuscados.set([]);
    this.buscaAdmin.reset('');
    this.aplicacoes.set([]);
    this.codigosOem.set([]);
    this.galeriaAdmin.set([]);
    this.estadoProgreso.set(null);
  }

  private parseAnoSeguro(valor: unknown): number | null {
    if (valor === null || valor === undefined || String(valor).trim() === '') return null;
    const n = Number(valor);
    return Number.isFinite(n) && n >= 1900 && n <= 2100 ? Math.trunc(n) : null;
  }

  async guardarProducto(): Promise<void> {
    this.manualCodigo.markAsTouched();
    this.manualNombre.markAsTouched();
    this.manualPreco.markAsTouched();

    if (this.manualNombre.invalid || this.manualPreco.invalid || (!this.modoEdicion() && this.manualCodigo.invalid)) {
      this.mensaje.set({
        tipo: 'error',
        texto: 'Revise los campos obligatorios: Código (máx. 50), Nombre y Precio válido (>= 0).',
      });
      return;
    }

    this.guardando.set(true);
    this.mensaje.set(null);
    this.estadoProgreso.set('Guardando datos de la pieza...');

    try {
      const codigoStr = this.manualCodigo.getRawValue().trim().toUpperCase();
      const precoNum = Number(this.manualPreco.value ?? 0);
      const estoqueNum = Math.max(0, Math.trunc(Number(this.manualEstoque.value ?? 0) || 0));

      const novoProduto = {
        codigoInterno: codigoStr,
        nomePeca: this.manualNombre.value.trim(),
        marcaPrincipal: this.manualMarca.value?.trim() || 'GENÉRICO',
        preco: Number.isFinite(precoNum) && precoNum >= 0 ? precoNum : 0,
        quantidadeEstoque: estoqueNum,
        categoria: this.manualCategoria.value,
        descripcion: this.descripcionProducto.value?.trim() || '',

        codigosCruzados: this.codigosOem()
          .filter((c) => c.codigo && c.codigo.trim() !== '')
          .map((c) => ({
            marcaFabricante: (c.marcaFabricante || 'OEM').trim().toUpperCase(),
            codigo: c.codigo.trim().toUpperCase(),
          })),

        aplicacoesVeiculo: this.aplicacoes()
          .filter((a) => (a.montadora && a.montadora.trim() !== '') || (a.veiculo && a.veiculo.trim() !== ''))
          .map((a) => ({
            montadora: (a.montadora || 'VARIOS').trim().toUpperCase(),
            veiculo: (a.veiculo || 'TODOS').trim().toUpperCase(),
            anoInicio: this.parseAnoSeguro(a.anoInicio),
            anoFim: this.parseAnoSeguro(a.anoFim),
          })),
      };

      // 1. Salva os dados básicos, OEM e aplicações no MySQL
      await firstValueFrom(this.http.post(environment.apiUrl.replace('/buscar', '/manual'), novoProduto));

      // 2. Faz upload apenas das fotos novas, com progresso visível
      const galeriaAtual = this.galeriaAdmin();
      const novasFotos = galeriaAtual.filter((item) => item.isNew && item.file);
      const urlsFinais: string[] = [];
      let uploadedCount = 0;

      for (let i = 0; i < galeriaAtual.length; i++) {
        const item = galeriaAtual[i];
        if (item.isNew && item.file) {
          uploadedCount++;
          this.estadoProgreso.set(`Subiendo foto ${uploadedCount} de ${novasFotos.length}...`);
          const idRandom = `${codigoStr}-${Date.now()}-${i}`;
          const urlSalva = await firstValueFrom(this.adminApi.subirImagen('productos', idRandom, item.file));
          urlsFinais.push(urlSalva);
        } else {
          urlsFinais.push(this.extrairCaminhoRelativo(item.url));
        }
      }

      // 3. Sincroniza galeria, imagem principal (inclusive limpeza se vazia) e descrição no MySQL + JSON
      this.estadoProgreso.set('Sincronizando galería...');
      const imagenPrincipal = urlsFinais.length > 0 ? urlsFinais[0] : '';

      await firstValueFrom(
        this.adminApi.guardarProducto(codigoStr, {
          descripcion: this.descripcionProducto.value.trim(),
          imagen: imagenPrincipal,
          imagenes: urlsFinais,
        }),
      );

      // Atualiza o estado local da galeria para refletir as URLs já salvas no servidor
      this.revocarPreviewsLocales();
      this.galeriaAdmin.set(urlsFinais.map((u) => ({ url: u, isNew: false })));
      this.atualizarPreviewPrincipal();

      await this.catalogo.recargar();
      this.mensaje.set({
        tipo: 'ok',
        texto: this.modoEdicion()
          ? `¡Pieza ${codigoStr} actualizada correctamente!`
          : `¡Pieza ${codigoStr} creada correctamente!`,
      });

      if (!this.modoEdicion()) {
        this.cancelarEdicion();
      }
    } catch (err) {
      this.mensaje.set({
        tipo: 'error',
        texto: this.extraerMensajeError(err, 'Error al guardar el producto. Verifique los datos e intente nuevamente.'),
      });
    } finally {
      this.guardando.set(false);
      this.estadoProgreso.set(null);
    }
  }

  async eliminarProducto(): Promise<void> {
    const codigo = this.manualCodigo.getRawValue().trim().toUpperCase();
    if (!confirm(`ATENCIÓN: ¿Está seguro que desea eliminar permanentemente la pieza ${codigo}?`)) return;
    this.guardando.set(true);
    this.estadoProgreso.set('Eliminando pieza...');
    try {
      await firstValueFrom(this.adminApi.eliminarProducto(codigo));
      this.mensaje.set({ tipo: 'ok', texto: `Pieza ${codigo} eliminada correctamente.` });
      this.cancelarEdicion();
      await this.catalogo.recargar();
    } catch (err) {
      this.mensaje.set({
        tipo: 'error',
        texto: this.extraerMensajeError(err, 'Error al eliminar la pieza.'),
      });
    } finally {
      this.guardando.set(false);
      this.estadoProgreso.set(null);
    }
  }

  // ==========================================
  // CSV e BANNERS
  // ==========================================
  onArchivoCsv(e: Event): void {
    const input = e.target as HTMLInputElement;
    this.archivoCsv = input.files?.[0] || null;
    input.value = '';
  }

  async subirCsv(): Promise<void> {
    if (!this.archivoCsv) return;
    this.guardando.set(true);
    this.estadoProgreso.set('Importando archivo CSV...');
    try {
      const res = await firstValueFrom(this.adminApi.importarCsv(this.archivoCsv));
      const errosInfo = res.erros?.length ? ` | Errores: ${res.erros.length}` : '';
      this.mensaje.set({
        tipo: 'ok',
        texto: `Importación finalizada — Nuevos: ${res.importados} | Actualizados: ${res.atualizados}${errosInfo}`,
      });
      this.archivoCsv = null;
    } catch (err) {
      this.mensaje.set({ tipo: 'error', texto: this.extraerMensajeError(err, 'Error al importar CSV.') });
    } finally {
      this.guardando.set(false);
      this.estadoProgreso.set(null);
    }
  }

  async cargarBanners(): Promise<void> {
    try {
      const contenido = await firstValueFrom(this.adminApi.obtenerContenido());
      const sec = contenido.secciones['BANNERS_HOME'];
      if (sec?.descripcion) this.banners.set(JSON.parse(sec.descripcion));
    } catch {}
  }

  async subirBanner(event: Event, tipo: 'imagen' | 'video'): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0];
    input.value = '';
    if (!rawFile) return;

    this.guardando.set(true);
    this.estadoProgreso.set(tipo === 'imagen' ? 'Optimizando y subiendo banner...' : 'Subiendo video...');
    try {
      const file = tipo === 'imagen' ? await this.otimizarImagem(rawFile) : rawFile;
      const id = 'banner-' + Date.now();
      const url = await firstValueFrom(this.adminApi.subirImagen('secciones', id, file));
      const novos = [...this.banners(), { id, tipo, url }];
      await firstValueFrom(this.adminApi.guardarSeccion('BANNERS_HOME', { descripcion: JSON.stringify(novos) }));
      this.banners.set(novos);
      await this.catalogo.recargar();
      this.mensaje.set({ tipo: 'ok', texto: '¡Banner añadido al carrusel!' });
    } catch (err) {
      this.mensaje.set({ tipo: 'error', texto: this.extraerMensajeError(err, 'Error al subir banner.') });
    } finally {
      this.guardando.set(false);
      this.estadoProgreso.set(null);
    }
  }

  async eliminarBanner(id: string): Promise<void> {
    const novos = this.banners().filter((b) => b.id !== id);
    this.guardando.set(true);
    try {
      await firstValueFrom(this.adminApi.guardarSeccion('BANNERS_HOME', { descripcion: JSON.stringify(novos) }));
      this.banners.set(novos);
      await this.catalogo.recargar();
      this.mensaje.set({ tipo: 'ok', texto: 'Slide eliminado.' });
    } catch (err) {
      this.mensaje.set({ tipo: 'error', texto: this.extraerMensajeError(err, 'Error al eliminar banner.') });
    } finally {
      this.guardando.set(false);
    }
  }

  agregarAplicacao(): void {
    this.aplicacoes.update((a) => [...a, { montadora: '', veiculo: '', anoInicio: null, anoFim: null }]);
  }

  removerAplicacao(idx: number): void {
    this.aplicacoes.update((a) => a.filter((_, i) => i !== idx));
  }

  actualizarAplicacao(idx: number, campo: keyof AplicacaoVeiculo, valor: unknown): void {
    this.aplicacoes.update((a) => {
      const newA = [...a];
      newA[idx] = { ...newA[idx], [campo]: valor };
      return newA;
    });
  }

  agregarCodigo(): void {
    this.codigosOem.update((c) => [...c, { marcaFabricante: '', codigo: '' }]);
  }

  aplicarLoteOem(): void {
    const bruto = this.textoLoteOem.value.trim();
    if (!bruto) return;
    const marca = this.marcaLoteOem.value.trim() || 'OEM';
    const itens = bruto
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (itens.length > 0) {
      this.codigosOem.update((atual) => [
        ...atual,
        ...itens.map((codigo) => ({ marcaFabricante: marca, codigo })),
      ]);
    }
    this.textoLoteOem.reset('');
    this.mostrarLoteOem.set(false);
  }

  aplicarLoteAplicacoes(): void {
    const bruto = this.textoLoteAplicacoes.value.trim();
    if (!bruto) return;
    const montadora = this.montadoraLote.value.trim() || 'VARIOS';
    const itens = bruto
      .split(/[\r\n;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (itens.length > 0) {
      this.aplicacoes.update((atual) => [
        ...atual,
        ...itens.map((veiculo) => ({ montadora, veiculo, anoInicio: null, anoFim: null })),
      ]);
    }
    this.textoLoteAplicacoes.reset('');
    this.mostrarLoteAplicacoes.set(false);
  }

  removerCodigo(idx: number): void {
    this.codigosOem.update((c) => c.filter((_, i) => i !== idx));
  }

  actualizarCodigo(idx: number, campo: keyof CodigoCruzado, valor: unknown): void {
    this.codigosOem.update((c) => {
      const newC = [...c];
      newC[idx] = { ...newC[idx], [campo]: valor };
      return newC;
    });
  }

  private extraerMensajeError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) return 'Sin conexión con el servidor. Verifique su internet o el backend.';
      if (err.status === 401) return 'PIN inválido o sesión expirada. Vuelva a iniciar sesión.';
      if (err.status === 413) return 'El archivo es demasiado pesado.';
      const body = err.error;
      if (body && typeof body === 'object' && 'erro' in body && typeof body.erro === 'string') {
        return body.erro;
      }
      if (typeof body === 'string' && body.trim()) return body;
    }
    return fallback;
  }
}

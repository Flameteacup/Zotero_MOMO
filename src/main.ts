import type { ZoteroLike } from "./core/types";
import { createZoteroGlossaryStorage, GlossaryService } from "./services/glossary";
import { ZoteroHttpClient } from "./services/http";
import { MaiMemoClient, MaiMemoManager } from "./services/maimemo";
import { TranslatorService } from "./services/translator";
import { SelectionPopupController } from "./ui/selectionPopup";

export interface StartupContext {
  id: string;
  version: string;
  rootURI: string;
}

class MomoTranslateApp {
  private pluginID = "momo-translate@zotero.local";
  private prefPaneID: string | null = null;
  private manager: MaiMemoManager | null = null;
  private translator: TranslatorService | null = null;
  private glossary: GlossaryService | null = null;
  private popupController: SelectionPopupController | null = null;

  private getZotero(): ZoteroLike | null {
    const g = globalThis as { Zotero?: ZoteroLike };
    return g.Zotero ?? null;
  }

  getManager(): MaiMemoManager | null {
    return this.manager;
  }

  getTranslator(): TranslatorService | null {
    return this.translator;
  }

  getGlossary(): GlossaryService | null {
    return this.glossary;
  }

  openPreferences(): void {
    const zotero = this.getZotero();
    zotero?.Utilities.Internal.openPreferences(this.prefPaneID ?? undefined);
  }

  async startup(ctx: StartupContext): Promise<void> {
    const zotero = this.getZotero();
    if (!zotero) return;

    this.pluginID = ctx.id || this.pluginID;

    const http = new ZoteroHttpClient(zotero);
    const apiClient = new MaiMemoClient(http);
    this.manager = new MaiMemoManager(apiClient);
    this.translator = new TranslatorService(http);
    this.glossary = new GlossaryService(createZoteroGlossaryStorage(zotero));

    // Expose runtime handle so preferences.js can reuse cached services
    zotero.MomoTranslate = {
      pluginID: this.pluginID,
      getManager: () => this.manager,
      getTranslator: () => this.translator,
      getGlossary: () => this.glossary,
      openPreferences: () => this.openPreferences(),
    };

    // Register Zotero 7–10 reader text selection popup hook
    this.popupController = new SelectionPopupController({
      zotero,
      pluginID: this.pluginID,
      manager: this.manager,
      translator: this.translator,
      glossary: this.glossary,
      openPreferences: () => this.openPreferences(),
    });
    this.popupController.register();

    // Register native preference pane
    try {
      const paneID = await zotero.PreferencePanes.register({
        pluginID: this.pluginID,
        src: `${ctx.rootURI}content/preferences.xhtml`,
        scripts: [`${ctx.rootURI}content/preferences.js`],
        stylesheets: [`${ctx.rootURI}content/preferences.css`],
        label: "墨墨划词生词本",
        image: `${ctx.rootURI}content/icon-96.png`,
      });
      this.prefPaneID = paneID;
    } catch (err) {
      zotero.logError?.(err);
    }

    zotero.debug?.(`[MomoTranslate] Started v${ctx.version} (${this.pluginID})`);
  }

  onMainWindowLoad(_window: Window): void {
    // Reserved for future window-level toolbar actions
  }

  onMainWindowUnload(_window: Window): void {
    // Reserved for cleanup
  }

  async shutdown(): Promise<void> {
    const zotero = this.getZotero();
    await this.popupController?.unregister();
    this.popupController = null;

    if (this.prefPaneID && zotero?.PreferencePanes?.unregister) {
      try {
        zotero.PreferencePanes.unregister(this.prefPaneID);
      } catch {
        // Ignore teardown errors
      }
    }
    await this.manager?.flushPendingWrites();
    await this.glossary?.flushPendingWrites();
    this.prefPaneID = null;
    this.manager = null;
    this.translator = null;
    this.glossary = null;
  }
}

export const MomoTranslatePlugin = new MomoTranslateApp();
export default MomoTranslatePlugin;

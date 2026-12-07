import React from 'react';

import {talentUIRegistry} from './TalentUIRegistry';
import {RenderHtmlTalentUI} from './RenderHtmlTalentUI';
import {WebSearchTalentUI} from './WebSearchTalentUI';
import {VaultWritePreview} from '../../components/VaultWritePreview/VaultWritePreview';
import {VAULT_WRITE_TALENTS} from '../vault/vaultPrompt';
import type {TalentResult} from './types';

let registered = false;

// Separate from registerDefaultTalents so the talent UI (which pulls the
// bottom-sheet tree) is never in the module graph of engine-logic consumers.
export function registerDefaultTalentUIs(): void {
  if (registered) {
    return;
  }
  talentUIRegistry.register(new RenderHtmlTalentUI());
  talentUIRegistry.register(new WebSearchTalentUI());
  for (const name of VAULT_WRITE_TALENTS) {
    talentUIRegistry.register({
      name,
      renderResult(result: TalentResult) {
        if (result.type !== 'text') {
          return null;
        }
        return React.createElement(VaultWritePreview, {
          summary: result.summary,
        });
      },
    });
  }
  registered = true;
}

export function resetRegisteredTalentUIsFlag(): void {
  registered = false;
}

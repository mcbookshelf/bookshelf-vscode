import { DefaultScopeComputation, inject, type AstNodeDescription, type Module } from 'langium';
import { createDefaultModule, createDefaultSharedModule, type DefaultSharedModuleContext, type LangiumServices, type PartialLangiumServices } from 'langium/lsp';
import { BsdocCompletionProvider } from './lsp/completion.js';
import { BsdocFoldingRangeProvider } from './lsp/folding.js';
import { BsdocHoverProvider } from './lsp/hover.js';
import { BsdocSemanticTokenProvider } from './lsp/semantic-tokens.js';
import { BsdocGeneratedModule, BsdocGeneratedSharedModule } from './generated/module.js';
import { BsdocLexer } from './parser/lexer.js';
import { BsdocTokenBuilder } from './parser/token-builder.js';
import { BsdocValueConverter } from './parser/value-converter.js';
import { registerValidationChecks } from './validation/index.js';

class DefinitionsStayInTheirFile extends DefaultScopeComputation {

    override async collectExportedSymbols(): Promise<AstNodeDescription[]> {
        return [];
    }
}

export const BsdocModule: Module<LangiumServices, PartialLangiumServices> = {
    parser: {
        TokenBuilder: () => new BsdocTokenBuilder(),
        Lexer: (services) => new BsdocLexer(services),
        ValueConverter: () => new BsdocValueConverter(),
    },
    references: {
        ScopeComputation: (services) => new DefinitionsStayInTheirFile(services),
    },
    lsp: {
        CompletionProvider: (services) => new BsdocCompletionProvider(services),
        FoldingRangeProvider: (services) => new BsdocFoldingRangeProvider(services),
        HoverProvider: (services) => new BsdocHoverProvider(services),
        SemanticTokenProvider: (services) => new BsdocSemanticTokenProvider(services),
    },
};

export function createBsdocServices(context: DefaultSharedModuleContext) {
    const shared = inject(createDefaultSharedModule(context), BsdocGeneratedSharedModule);
    const Bsdoc = inject(createDefaultModule({ shared }), BsdocGeneratedModule, BsdocModule);
    shared.ServiceRegistry.register(Bsdoc);
    registerValidationChecks(Bsdoc);
    if (!context.connection) {
        // outside a language server, no client sends the configuration
        shared.workspace.ConfigurationProvider.initialized({});
    }
    return { shared, Bsdoc };
}

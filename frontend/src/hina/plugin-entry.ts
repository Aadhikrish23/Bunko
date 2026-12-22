import * as plugin from './plugin';

// A built plugin registers itself where the shell looks for it (Hina module contract, section 9).
const shell = window as unknown as { __hinaPlugins?: Record<string, unknown> };
(shell.__hinaPlugins ??= {}).bunko = plugin;

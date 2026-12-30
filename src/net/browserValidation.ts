import { z } from 'zod';

// Configure Zod before the browser imports schemas. The production CSP blocks its codegen probe.
z.config({ jitless: true });

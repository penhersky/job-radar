import { EnvError } from "@job-radar/config";
import { buildProgram, EXIT_NOT_IMPLEMENTED, NotImplementedError } from "./program";

try {
  await buildProgram().parseAsync(process.argv);
} catch (err) {
  if (err instanceof NotImplementedError) {
    console.error(err.message);
    process.exit(EXIT_NOT_IMPLEMENTED);
  }
  if (err instanceof EnvError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

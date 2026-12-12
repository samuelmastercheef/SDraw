/**
 * Điểm chạy cầu nối stdio của S Draw (build ra out/main/mcpBridge.js, để ngoài asar).
 *   ELECTRON_RUN_AS_NODE=1 "<file chạy S Draw>" mcpBridge.js "<thư mục dữ liệu S Draw>"
 */
import { runBridge } from './mcpBridgeCore'

const userData = process.argv[2]
if (!userData) {
  process.stderr.write('Cần thư mục dữ liệu S Draw làm tham số\n')
  process.exit(2)
}
void runBridge(userData, process.stdin, (s) => process.stdout.write(s)).then(() => process.exit(0))

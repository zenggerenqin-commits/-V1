# 出入库管理系统 · Агуулахын орлого, зарлагын систем
Алтан Жирэм（纸箱厂，含蛋托）/ Баялаг Эмээлт（饲料厂）

## 一、上传到 GitHub（不用敲命令，网页操作）
1. 解压 `aj-be-inventory.zip`，得到 `inventory-system` 文件夹。
2. 登录 GitHub（zenggerenqin-commits）→ 右上角 **+** → **New repository**，名字填 `aj-be-inventory`，选 **Private**，点 **Create repository**。
3. 在新仓库页面点 **uploading an existing file**，把 `inventory-system` 文件夹**里面的所有文件和 public 文件夹**一起拖进去（不要拖外层文件夹本身），点 **Commit changes**。
   - 拖完后仓库首页应能直接看到 `server.js`、`package.json`、`public` 文件夹。

## 二、在 Railway 部署
1. 打开 railway.app → **New Project** → **Deploy from GitHub repo** → 选 `aj-be-inventory`。
2. 在同一个项目里点 **+ Create** → **Database** → **PostgreSQL**（这是新数据库，和 AJ、报销系统的数据库互不影响）。
3. 点网站服务（aj-be-inventory）→ **Variables** → **New Variable** → 选 **Add Reference** → 选 Postgres 的 `DATABASE_URL`。保存后会自动重新部署。
4. 网站服务 → **Settings** → **Networking** → **Generate Domain**，得到网址，例如 `https://aj-be-inventory-production.up.railway.app`。
5. 打开网址，看到登录页就成功了。

## 三、第一次使用
1. **第一个注册的人自动成为管理员（Admin）**——部署好后请你本人马上第一个注册。
2. 让 Ренчин（仁钦）、Сайжрах（财吉）、BOSS 和员工各自注册，注册时选择想要的角色和公司。
3. 管理员进入「用户 Хэрэглэгч」页面：确认角色（财务经理 / 执行经理 / BOSS / 员工）和所属公司，点「同意」启用账号。
   - 审批人要勾选他负责的公司（AJ、BE 都管就都勾上）。
4. 「库存 Үлдэгдэл」页面已按 Excel 表的当前结存写入期初库存，管理员可点「修改期初」更正。

## 四、手机 APP
- 手机浏览器打开网址 → 菜单 → **添加到主屏幕 / Add to Home Screen**（iPhone 用 Safari 的分享按钮）。之后桌面上会有「Агуулах」图标，像 APP 一样全屏使用，可直接拍照上传。

## 五、流程说明
- 申请人提交出库/入库申请 → 财务经理 Ренчин 同意 → 执行经理 Сайжрах 同意 → 显示绿色 **Approved**，库存才变动。
- 审批完成前申请人可随时「撤回」，修改后重新提交会**重新从财务经理开始审批**。被驳回的也可修改后重新提交。
- 只有 Approved 的单据才能打印「一式三份」：第一联取货人、第二联出库人、第三联财务存档。未批准的单据打印会带「无效」水印。
- BOSS 只能查看全部单据、库存和导出，不能修改或审批。
- 管理员可以「作废」已批准的单据（需写原因），作废后库存自动恢复。

## 注意
- 不要把数据库密码、Railway 变量截图发给别人。
- 照片存在数据库里（已自动压缩），每张单据最多 20 张。

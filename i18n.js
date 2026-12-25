'use strict';
// UI copy only. Keep serialized values, formulas, and device identifiers in their original form.
let language = 'en';
try {
  if (localStorage.getItem('goreblaster.language') === 'zh-CN') language = 'zh-CN'
} catch {}
function setLanguage(code) {
  language = code;
  document.documentElement.lang = code;
  document.title = code === 'en' ? 'Goreblaster · Sequence Editor' : 'Goreblaster · 序列编辑器';
  try { localStorage.setItem('goreblaster.language',code) } catch {}
}
setLanguage(language);

const chinese = new Map(`File ▾|文件 ▾
Run ▾|运行 ▾
Tools ▾|工具 ▾
File|文件
Run|运行
Tools|工具
Undo|撤销
Redo|重做
Save|保存
Close|关闭
Cancel|取消
New sequence|新建序列
Restore last autosave|恢复上次自动保存
RF0 amplitude scan|RF0 振幅扫描
RF0 bench test|RF0 台架测试
Load example|加载示例
Open JSON…|打开 JSON…
Save sequence JSON|保存序列 JSON
Export Weiyi plan|导出未仪执行计划
Sequence|序列
Override|覆盖
Analog|模拟量
Digital|数字量
Variables|变量
Pulses|脉冲
Channels|通道
Event log|事件日志
Hardware|硬件
Run Manager|运行管理
Channel manager|通道管理
Channel Manager|通道管理
Pulse editor|脉冲编辑器
Hardware Manager|硬件管理
Local simulation|本地仿真
Simulation · local server|仿真 · 本地服务器
Simulation|仿真
Simulate|仿真
Ready|就绪
Running|运行中
Paused|已暂停
Completed|已完成
Aborted|已停止
Stopping|正在停止
Pause requested|已请求暂停
Check inputs|检查输入
Empty sequence|空序列
Add a channel|添加通道
Add a timestep|添加时间步
Choose a resource in Channel Manager and give it a name.|在通道管理中选择资源并为其命名。
Set the duration and outputs for your first step.|设置第一个时间步的时长和输出。
Right-click a numeric field to link a variable. The timeline uses equal-width steps.|右键单击数值框可关联变量。时间轴按等宽时间步显示。
+ Channel|+ 通道
+ Timestep|+ 时间步
Sequence name|序列名称
Expand|展开
Collapse|折叠
Compact|紧凑
Normal|标准
Tall|加高
Zoom|缩放
Time in ms|时间（毫秒）
Run Iteration|运行当前迭代
Play the selected iteration once|运行所选迭代一次
Repeat|循环
Repeat the selected iteration until stopped|循环运行当前迭代，直到停止
Run List|运行列表
Run List in order (F12)|顺序运行列表 (F12)
Run List in Random Order|随机运行列表
Run List in Random Order (Shift+F12)|随机运行列表 (Shift+F12)
Pause|暂停
Resume|继续
Stop|停止
Simulation playback|仿真播放
Name|名称
Duration|时长
Duration unit|时长单位
Duration (ms)|时长 (ms)
Group|分组
Enabled|已启用
Disabled|已禁用
Notes|备注
Insert before|前插时间步
Insert after|后插时间步
Duplicate|复制
Move left|左移
Move right|右移
Delete|删除
Copy across|复制到所有时间步
Waveform ↗|波形 ↗
Channels ↗|通道 ↗
Click a digital cell to toggle. Right-click a timestep for more actions.|点击数字量单元格切换电平。右键单击时间步可查看更多操作。
RF envelope|射频包络
± bounds|± 边界
Amplitude|振幅
Frequency|频率
Phase|相位
Voltage|电压
High|高电平
Low|低电平
Continue|延续
Hold|保持
Curve|曲线
Continue previous|延续上一步
Start|起点
End|终点
Peak|峰值
Manual|手动
New variable|新建变量
Create and link|创建并关联
Analog waveform editor|模拟量波形编辑器
DDS waveform editor|DDS 波形编辑器
RF waveform|射频波形
Timestep|时间步
Slot|插槽
Shape|波形
Parameter|参数
Preview|预览
Waveform slot|波形插槽
Output|输出
Envelope|包络
Edit plug-in|编辑插件
Add first timestep|添加首个时间步
Add Analog in Channel Manager|在通道管理中添加模拟量通道
Add DDS in Channel Manager|在通道管理中添加 DDS 通道
Add RWG in Channel Manager|在通道管理中添加 RWG 通道
Shaded limits show the RF envelope, using summed amplitudes for multiple tones. Open a slot for RF detail.|阴影显示射频包络边界，多频信号使用振幅之和。打开插槽查看射频细节。
Right-click a number to link a variable. Time axis follows timestep durations.|右键单击数值可关联变量。时间轴按实际时长显示。
↳ follows the previous enabled endpoint. Type a value to override. Clear a start field to follow again. Pulses return to their start value.|↳ 表示延续上一个已启用时间步的终值。输入数值可覆盖，清空起点可恢复延续。脉冲结束时返回初值。
Test duration (ms)|测试时长 (ms)
Simulate overrides|仿真覆盖输出
Test overrides on hardware|在硬件上测试覆盖输出
Channel overrides|通道覆盖
Release all|解除全部覆盖
Preview in sequence|在序列中预览
Channel|通道
Address|地址
Sequence / override|序列 / 覆盖
Forced value|强制值
Follow sequence|跟随序列
Release|解除覆盖
Test only the forced channels for the specified time. Other digital lines go low and other RF ports idle. The entire rack may be initialized.|在指定时间内仅测试强制输出的通道。其他数字通道变为低电平，其他射频端口进入空闲状态。整个机架可能会被初始化。
Simulate a constant output across all steps, including TTL pulses. Overrides take priority and are included in exported plans. Use Test overrides for a separate timed output.|强制所有时间步输出恒定值，包括 TTL 脉冲期间。覆盖设置优先并写入导出计划。可单独进行限时覆盖测试。
Variables and lists|变量与列表
Lock Lists|锁定列表
Unlock Lists|解锁列表
Reset iteration|重置迭代
Add Variable|添加变量
+ Variable|+ 变量
Source|来源
Value or equation|数值或公式
Current|当前值
Unit|单位
Links|关联数
Equation|公式
List Filler|列表生成器
Target|目标列表
Spacing|间隔方式
Step|步长
Points|点数
Fill|填充
Shuffle|打乱
On|开
Off|关
Choose Manual, Equation or a numbered list. Use variable names in equations, for example 2 * detuning + 80.|选择手动、公式或编号列表。公式可引用变量名，例如 2 * detuning + 80。
Paste one value per line or separate with commas. Click the separator after a list to switch between paired (,) and nested (×). The last group advances fastest.|每行粘贴一个值，或用逗号分隔。点击列表后的分隔符切换配对（,）或嵌套（×）。最后一组变化最快。
TTL pulses|TTL 脉冲
+ Add pulse|+ 添加脉冲
+ Pulse|+ 脉冲
Start step|起始时间步
End step|结束时间步
Pre / delay (µs)|提前 / 延迟 (µs)
Post / advance (µs)|延后 / 提前 (µs)
Level|电平
Width|宽度
Anchor the leading edge to the start of a step and the trailing edge to the end of a step. A negative offset advances an edge. A positive offset delays it. Outside the pulse the grid value applies.|前沿以起始时间步的开头为基准，后沿以结束时间步的末尾为基准。负偏移表示提前，正偏移表示延迟。脉冲外使用序列表中的电平。
Scan hardware|扫描硬件
Hardware details|硬件详情
Manual address|手动输入地址
Back to sequence|返回序列
Available resources|可用资源
All|全部
All sources|所有来源
Rack probe|机架探测
Configured|已配置
Adapter address|适配器地址
Limits file|限制文件
Type|类型
Select|选择
Assigned|已分配
Resource|资源
Color|颜色
View|查看
Sequence channels|序列通道
Add channel|添加通道
Channel name|通道名称
Add to sequence|添加到序列
Specify a resource address|指定资源地址
No channels assigned.|尚未分配通道。
Each resource can be assigned once. Change a channel name here.|每个资源只能分配一次。可在此修改通道名称。
Only rack probe results identify installed resources. Configured addresses and simulation ports are listed separately.|仅机架探测结果可确认已安装的资源。配置地址和仿真端口单独列出。
Offline · start the local server to scan.|离线 · 启动本地服务器后可扫描。
Refresh runs|刷新运行记录
Select run|选择运行记录
Download log|下载日志
Restore snapshot|恢复快照
Event|事件
Shot|实验次数
Seen UTC|观测时间 UTC
Shot time|本次计时
Host elapsed|主机计时
Live variables|实时变量
Idle|空闲
No variables in this run|本次运行没有变量
Waiting for a run|等待运行
Iteration|迭代
Variables|变量
Scan interfaces and rack|扫描接口及机架
Controller|控制器
Connect for next run|连接以供下次运行
Disconnect|断开连接
Serial port|串口
Description|说明
Serial number|序列号
USB devices reported by OS|操作系统报告的 USB 设备
Detected slot|检测到的插槽
Model|型号
Firmware|固件
Download limits template|下载限制模板
Limits|限制
Blocked|已阻止
Assign in Channels|在通道中分配
Configured and adapter addresses are possibilities, not detected devices. Limits come from limits.json on the controller computer. Adding channels only edits the sequence.|配置地址和适配器地址仅为候选资源，尚未确认设备存在。限制来自控制计算机的 limits.json。添加通道仅修改序列。
Queue options|队列选项
Repeats|重复次数
Delay between shots (ms)|两次实验间延迟 (ms)
Hardware list order|硬件列表顺序
In order|顺序
Random per repeat|每轮随机
Edit lists|编辑列表
Run history|运行记录
Physical output|硬件输出
Check list offline|离线检查列表
Run current on hardware|在硬件上运行当前迭代
Run list on hardware|在硬件上运行列表
Repeat loops one iteration until Stop. List buttons use the repeat count and delay above.|循环运行当前迭代，直到停止。列表运行使用上方的重复次数和延迟。
F12 simulates an ordered list. Shift+F12 shuffles each pass. Live runs validate every iteration, open the driver per shot and request idle afterward. Pause and abort apply between shots. Browser closure does not stop the server.|F12 顺序仿真列表，Shift+F12 每轮随机排序。硬件运行会验证每次迭代，每次实验打开驱动并在结束时请求空闲。暂停和停止在两次实验之间生效。关闭浏览器不会停止服务器。`.split('\n').map(line=>line.split('|')));
for (const line of `Gate|门控
Pulse|脉冲
Resource address|资源地址
e.g. Cooling AOM|例如 冷却光 AOM
No vendor rack probe. Slots 1 and 3 are configured only.|未安装厂商机架探测程序。插槽 1 和 3 仅为配置值。
Install pyserial for full serial identification.|安装 pyserial 以获取完整的串口信息。
No matching resources. Try another filter or enter a manual address.|没有匹配的资源。请更改筛选条件或手动输入地址。
Trigger edge|触发边沿
Low → High|低 → 高（上升沿）
High → Low|高 → 低（下降沿）
Expected response|预计响应时间
Solid green is the electrical TTL. Yellow dashes predict the device pulse if both edges are delayed by the lead time.|绿色实线为 TTL 电平，黄色虚线为预计的设备响应脉冲，假设两个边沿均延迟设定的提前量。
Voltage / TTL|电压 / TTL
Voltage settings|电压设置
RF voltages|射频电压
Uncalibrated|未校准
Invalid voltage|电压无效
Apply voltages|应用电压设置
Open end|未检测到结束边沿
Display only. Enter full-scale peak-to-peak volts for your RF load. Leave unknown values blank.|仅用于显示。请输入射频负载上的满量程峰峰值电压，未知时留空。
RF estimates assume linear scaling. Each tone uses the same calibration.|射频估算假设振幅线性变化。同一通道的各频率分量共用校准值。
No confirmed transition. Gray dashes mark the step start only.|未确认有效边沿。灰色虚线仅表示时间步起点。
Set the preceding TTL to the starting level. Changing direction sets the base to that level.|请将前一步 TTL 设为起始电平。切换方向时基础电平也将设为起始电平。
Drag to inspect time|拖动查看时间
Cursor|时间光标
Time (µs)|时间 (µs)
Follow simulation|跟随仿真
Output timestep|输出此时间步
Output forever · until Stop|持续输出，直至停止
Holding|持续输出中
Requesting idle|正在请求空闲
Stopped|已停止
Stop to release|点击停止以解除保持
LIVE · Output forever|硬件持续输出
Retention is unverified. Initialization affects the rack. Proceed?|保持功能未经硬件验证。初始化会影响机架。是否继续？
Commands are excluded. Timed output requests idle after the hold.|不发送命令。定时输出结束后请求空闲。
No timer. Closing the browser does not stop the server. Stop requests idle. Verify the outputs independently.|无定时器。关闭浏览器不会停止服务器。点击停止请求空闲。请独立检查实际输出。
Scope CSV|示波器 CSV
Capture|实测波形
Residual|残差
Zoom to the capture|请缩放至采集范围
Configured phase references|按设定的相位参考
Phase reference|相位参考
Sequence start|序列起点
Timestep start|时间步起点
Phase is an offset from the oscillator running since sequence start. Continue keeps the last amplitude, frequency and phase offset. It never replays a ramp or resets the oscillator.|相位为相对于从序列起点连续运行的振荡器的偏移。延续会保持上一时间步结束时的振幅、频率和相位偏移，不会重播曲线或重置振荡器。
Phase is set at this timestep’s first sample. This can cause a phase jump.|相位以本时间步的第一个采样点为准，可能发生相位跳变。
Phase is specified at sequence time zero. Equal frequency and phase give a continuous sine across steps.|相位以序列零时刻为准。相邻时间步的频率与相位相同时，正弦波保持连续。
Off|关闭
Mute RF|关闭射频
RF muted for this timestep.|此时间步关闭射频。
Legacy inheritance|旧版继承
Legacy inheritance keeps the previous RF settings. Select Off or a waveform to replace it.|旧版序列继承前一步的射频设置。选择关闭或新波形即可替换。
Modeled sample|模拟瞬时值
List index (0-based)|列表索引（从 0 开始）
RWG shows the modeled end sample. Output starts a new shot with the final tone settings.|RWG 显示模拟的末端瞬时值。输出时使用最终的音调参数开始新一轮运行。
Restart each step · simulation|每步重置相位（仿真）
Simulation only|仅仿真
RWG register model · phase unverified|RWG 寄存器模型 · 相位未经实测验证
time_ns,voltage_V · zero at the boundary|time_ns,voltage_V · 时间步边界为零点
Choose a boundary between equal-frequency single-tone holds.|请选择两个同频单频保持时间步之间的边界。
Channel values|通道数值
Final values immediately before|结束前的输出值
Command only|仅命令
One timed hold only. Commands are excluded. Hardware requests idle afterward.|仅执行一次定时保持，不发送命令。结束后请求硬件进入空闲状态。
Release overrides and resolve trigger warnings first.|请先解除覆盖并解决触发警告。
Hold duration (ms)|保持时长 (ms)
Simulate hold|仿真保持
Output on hardware|在硬件上输出
Pre-trigger|预触发
Advance a camera or shutter edge|提前触发相机或快门
Lead (µs)|提前量 (µs)
End mode|结束方式
Fixed width|固定脉宽
Through step end|保持至时间步结束
Active level|有效电平
On conflict|冲突处理
Time zoom|时间缩放
Zoom to boundary|放大时间步边界
Fit sequence|完整序列
Reset zoom|重置缩放
Show cycles|显示周期
Continuous phase|连续相位
Restart each step|每步重置相位
Reference|参考时间
Span|时间范围
Envelope only. Zoom in to resolve cycles.|当前仅显示包络，放大即可查看振荡周期。
Wheel to zoom, drag to pan. Times are relative to the gold reference.|滚轮缩放，拖动平移。时间相对于金色参考线显示。
Simulated phase model. Δ is the signal jump at the boundary, not a hardware measurement.|相位采用仿真模型。Δ 表示边界处的信号跳变量，非硬件实测值。
Pre-trigger wins|预触发优先
Skip entire trigger|跳过整个触发
Skipped|已跳过
Base level in this step|本步基础电平
The leading edge occurs before this step. Width starts at that edge.|前沿位于此时间步之前，脉宽从前沿开始计算。
Priority replaces only the overlap and can split or merge earlier pulses. It cannot guarantee a fresh edge.|优先模式仅覆盖重叠区间，可能分割或合并已有脉冲，无法保证产生新边沿。
Affected steps|受影响的时间步
Requested interval|请求区间
Step starts at|时间步起点
First affected iteration|首次受影响的迭代
Amber shows the request. Green shows the resolved TTL. The dashed line marks the step start.|橙色表示请求区间，绿色表示实际计算的 TTL 电平，虚线为时间步起点。
No leading edge|无前沿
No trailing edge|无后沿
Initial level unknown at sequence start|序列开始前的电平未知
Drag to insert between steps|拖动以插入其他时间步之间
Reset to default low|恢复默认低电平
Step output|时间步输出
Inherit the previous endpoint|延续上一步终值
Hold one RF tone|保持单频射频输出
Set constant values|设置恒定值
Plug-in library|插件库
Copy from sequence|从序列复制
Independent copy|独立副本
Instance name|实例名称
Apply to step|应用到时间步
Basic function|基本函数
Holds, shaped ramps and breakpoints|保持、渐变与断点
Coil transport|线圈输运
Minimum-jerk transfer|最小加加速度输运
Bias pulse|偏置脉冲
Rise, plateau and return|上升、保持、返回
DDS envelope|DDS 包络
Amplitude, frequency and phase|振幅、频率和相位
Frequency hop|跳频
Fixed carrier, continuous sideband phase|载波固定，边带相位连续
Output MHz|输出频率 MHz
Phase offset °|相位偏移 °
Keep the carrier fixed across the shot. Change the output frequency without reloading sideband phase. Changing the phase offset can cause a jump.|整次实验保持载频不变。改变输出频率时不重载边带相位。改变相位偏移可能引起相位跳变。
Example|示例
Local configuration|本地配置
Example layout|示例布局
Mismatch|不匹配
Sync|同步
Choose port|选择端口
Connect hardware|连接硬件
Connect local hardware|连接本地硬件
Local hardware|本地硬件
Start the Bridge on the computer connected to the rack. Use Start.bat for simulation or Hardware.bat for live mode.|请在连接机箱的电脑上启动本地服务。使用 Start.bat 进行仿真，或使用 Hardware.bat 进入硬件模式。
Download Bridge|下载本地服务
Setup guide|安装指南
Your sequence opens in a local tab. Scan there, verify the rack and authorize hardware runs locally. The two tabs keep separate drafts.|序列将在本地标签页中打开。请在本地扫描、核对机箱并授权运行。两个标签页分别保存草稿。
Allow pop-ups for this site and retry.|请允许此网站弹出窗口后重试。
Waiting for the local Bridge…|正在等待本地服务…
Draft sent. Confirm the import in the local tab.|草稿已发送，请在本地标签页确认导入。
No response. Start the updated Bridge on port 8765 and retry, or transfer the JSON manually.|无响应。请在 8765 端口启动新版服务后重试，或手动传输 JSON。
Open the website draft here and scan local interfaces? This replaces the local autosave. No outputs will run.|是否打开网站草稿并扫描本地接口？这将替换本地自动保存的内容，不会启动任何输出。
Open local Bridge|打开本地控制服务
Open the saved JSON locally to scan and run. Hardware permissions stay on this computer.|在本地打开保存的 JSON 文件以扫描和运行。硬件权限仅保留在本机。
No vendor probe. Slot assignments are unverified.|未安装厂商探测程序，槽位配置未经验证。
Main TTL 0 triggers FLEX DIO 0. Main TTL 1–7 and RWG MARK 0–3 are available for assignment.|主控 TTL 0 触发 FLEX DIO 0。可分配主控 TTL 1–7 和 RWG MARK 0–3。
FLEX DAC 0–3 use AD5791. DAC 8–39 use AD5372. DAC 4–7 lack initialization. DDS routing remains unverified.|FLEX DAC 0–3 使用 AD5791，8–39 使用 AD5372。4–7 未初始化，DDS 输出路径未验证。
Example only. Install a reviewed wys.py beside server.py to read your rack configuration.|仅为示例。请将已核对的 wys.py 放在 server.py 旁以读取机箱配置。
Verify slot order, wiring and all output limits. Initialization affects the entire rack. Authorize one run?|请核对槽位顺序、接线及所有输出限制。初始化将影响整个机箱。是否授权一次运行？
Frequency chirp|扫频
Sweep with soft amplitude edges|平滑振幅边沿扫频
Gaussian drive|高斯驱动
Gaussian amplitude with phase control|可调相位的高斯包络
Sine wave|正弦波
One continuous tone within the step|时间步内连续单频输出
Shaped RF pulse|射频整形脉冲
Draw the amplitude envelope|绘制振幅包络
Evaporation ramp|蒸发冷却斜坡
Exponential amplitude decay|振幅指数衰减
Multi-tone synth|多频合成
Up to 32 simultaneous RF tones|最多同时输出 32 个射频分量
Pulse train|脉冲串
Delay, width, period and count|延迟、脉宽、周期和数量
Frequency MHz|频率 MHz
Amplitude FS|振幅 FS
Phase °|相位 °
Carrier MHz|载频 MHz
Offset MHz|偏移 MHz
Function|函数
Linear|线性
Smooth|平滑
Exponential|指数
Logarithmic|对数
Minimum jerk|最小加加速度
Cosine|余弦
Power|幂函数
Gaussian pulse|高斯脉冲
Triangle pulse|三角脉冲
Sine pulse|正弦脉冲
Piecewise linear|分段线性
+ Breakpoint|+ 断点
Time %|时间 %
Remove|移除
+ Tone|+ 频率分量
Delay (µs)|延迟 (µs)
Period (µs)|周期 (µs)
Width (µs)|脉宽 (µs)
Count|数量
Right-click a number to link a variable|右键单击数值可关联变量
Import one cycle from points|从采样点导入一个周期
Fundamental MHz|基频 MHz
Samples|采样点
Convert to tones|转换为频率分量
Follow all parameters from the previous enabled step, including an active tone bank.|延续上一个启用时间步的所有参数，包括多频信号。
Tone 1 sets the carrier. Remaining tones use MHz offsets from it. Amplitudes are fractions of full scale.|第一个分量设置载频，其余分量设置相对载频的偏移（MHz）。振幅以满量程为单位。
Paste 3–64 equally spaced, zero-mean samples in full-scale units. Omit the repeated endpoint. Conversion replaces the draft tones and variable links with fixed harmonics. Only the resulting tones are saved.|粘贴 3–64 个等间距、均值为零的归一化采样点，省略重复终点。转换会以固定谐波替换草稿中的频率分量和变量关联。仅保存转换结果。
Hardware ready|硬件就绪
LIVE|硬件运行
Server unavailable · verify rack|服务器不可用 · 请检查机架
Main USB selection uses wys.intf_usb. Simulation only. Restart with python server.py --live to allow hardware requests.|主 USB 接口使用 wys.intf_usb。当前仅仿真。使用 python server.py --live 重启后可请求硬件输出。
Main USB selection uses wys.intf_usb. Hardware requests enabled.|主 USB 接口使用 wys.intf_usb。已启用硬件请求。
Open Start.bat (Windows), Start.command (Mac) or python server.py. Use the browser window opened by the server.|请运行 Start.bat（Windows）、Start.command（Mac）或 python server.py，并使用服务器打开的浏览器窗口。
Override active|覆盖已启用
Override active. Preview shows underlying step.|覆盖已启用。预览显示原时间步。
Step disabled. Preview assumes it is enabled.|此时间步已禁用。预览按启用状态显示。
RF detail|射频细节
RF sum|射频叠加
Line spectrum|线谱
local phase reference|局部相位参考
full step|整个时间步
Start value|起始值
End value|结束值
Replace all steps on this channel?|替换此通道的所有时间步？`.split('\n')) {
  const [key,value] = line.split('|');
  chinese.set(key,value)
}

function tr(text) {
  if (language === 'en') return text;
  const key = text.trim();
  if (!key) return text;
  let label = chinese.get(key);
  if (!label) {
    if (key.includes(' · ')) label = key.split(' · ').map(tr).join(' · ');
    else label = key
      .replace(/^(.+) (\(F\d+\))$/, (_,name,key)=>(chinese.get(name)||name)+' '+key)
      .replace(/^(▦\s+)(.+)$/,(_,icon,name)=>icon+(chinese.get(name)||name))
      .replace(/^(\d+) channels\s+\/\s+(\d+) steps$/, '$1 个通道 / $2 个时间步')
      .replace(/^Timestep (\d+) of (\d+)$/, '时间步 $1 / $2')
      .replace(/^(\d+) overrides$/, '$1 个覆盖')
      .replace(/^(\d+) values$/, '$1 个值')
      .replace(/^(\d+) iterations$/, '$1 次迭代')
      .replace(/^List (\d+) \(off\)$/, '列表 $1（关）')
      .replace(/^(Amplitude|Phase °|MHz|V) (start|end \/ peak)$/, (_,k,part)=>(chinese.get(k)||k)+(part==='start'?'起点':'终点 / 峰值'))
      .replace(/ (missing|found)$/, (_,state)=>state==='missing'?' 未安装':' 已安装')
      .replace(/^List (\d+)$/, '列表 $1')
      .replace(/^iteration (\d+|—)$/, '迭代 $1')
      .replace(/^Scan completed /, '扫描完成 ')
      .replace(/(\d+) serial interfaces/, '$1 个串口')
      .replace(/(\d+) USB devices/, '$1 个 USB 设备')
      .replace(/(\d+) detected cards/, '检测到 $1 张卡')
      .replace(/ ns near peak$/, ' ns（峰值附近）')
  }
  return text.replace(key,()=>label)
}

// Translate rendered labels without changing form values or the sequence model.
function localize(root) {
  if (language === 'en') return;
  const nodes = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  for(let node; (node=nodes.nextNode());) {
    const parent = node.parentElement;
    if (parent.closest('textarea,pre,[translate=no],.trackTitle b,.rackHeader span')) continue;
    if (parent.tagName==='OPTION') {
      if (!parent.hasAttribute('value')) parent.value=parent.textContent;
      if (parent.closest('[data-names]')) continue
    }
    const next = tr(node.data);
    if(next!==node.data) node.data=next
  }
  for(const el of root.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for(const attr of ['title','aria-label','placeholder'])
      if(el.hasAttribute(attr)) el.setAttribute(attr,tr(el.getAttribute(attr)))
  }
}

// Exclude user-supplied labels from the interface vocabulary.
function userLabel(value) {
  return '<span translate="no">'+esc(value)+'</span>'
}

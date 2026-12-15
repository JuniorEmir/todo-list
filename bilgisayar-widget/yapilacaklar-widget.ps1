# Yapılacaklar masaüstü widget'ı: başlık + bugünün işleri. Başlığa basınca site açılır (Opera varsa Opera'da, yoksa varsayılan tarayıcıda).
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Net.Http, System.Security
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Site = 'https://junioremir.github.io/todo-list/'
$Api = 'https://fgznmpebtxgoglruzufx.supabase.co/rest/v1/rpc/'
$ApiKey = 'sb_publishable_uyVsjyqs_P5bxk2zgIGnUg_ZT2QV98c'   # herkese açık anahtar; listeyi koruyan, onaylanan koddur
$Folder = Join-Path $env:LOCALAPPDATA 'YapilacaklarWidget'
$Startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Yapilacaklar widget.lnk'

$first = $false
$mutex = New-Object Threading.Mutex($true, 'YapilacaklarWidget', [ref]$first)
if (-not $first) { exit }
[void][IO.Directory]::CreateDirectory($Folder)

# --- Ayarlar ve gizli anahtar (anahtar yalnızca bu Windows kullanıcısının açabileceği şekilde saklanır) ---
$SettingsFile = Join-Path $Folder 'ayarlar.json'
$SecretFile = Join-Path $Folder 'anahtar.dat'
$S = @{ left = $null; top = $null; topmost = $false }
try { $j = Get-Content $SettingsFile -Raw -ErrorAction Stop | ConvertFrom-Json; $S.left = $j.left; $S.top = $j.top; $S.topmost = [bool]$j.topmost } catch {}
function Save-Settings { try { $S | ConvertTo-Json | Out-File $SettingsFile -Encoding utf8 } catch {} }
function Read-Secret {
  try { [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($SecretFile), $null, 'CurrentUser')) } catch { $null }
}
function Save-Secret($value) {
  [IO.File]::WriteAllBytes($SecretFile, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($value), $null, 'CurrentUser'))
}

# --- Pencere ---
$light = $true
try { $light = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction Stop).AppsUseLightTheme -ne 0 } catch {}
$C = if ($light) { @{ bg = '#FFFFFF'; fg = '#1A2233'; muted = '#5B6678'; line = '#D5DCE7'; ring = '#8592A6'; accent = '#2F5FD0'; done = '#1F8A5B'; hover = '#F0F3F8' } }
     else { @{ bg = '#1A202B'; fg = '#E8ECF4'; muted = '#A3AEC0'; line = '#303949'; ring = '#7F8CA1'; accent = '#8FB0FF'; done = '#58C592'; hover = '#252D3B' } }
function Get-Brush($name) { (New-Object Windows.Media.BrushConverter).ConvertFromString($C[$name]) }

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="Yapılacaklar" Width="320" SizeToContent="Height" WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  ResizeMode="NoResize" ShowInTaskbar="False" FontFamily="Segoe UI" FontSize="14" UseLayoutRounding="True">
  <Window.Resources>
    <Style x:Key="Flat" TargetType="Button">
      <Setter Property="Background" Value="Transparent"/><Setter Property="Cursor" Value="Hand"/>
      <Setter Property="HorizontalContentAlignment" Value="Stretch"/><Setter Property="Padding" Value="8,7"/>
      <Setter Property="FocusVisualStyle" Value="{x:Null}"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
        <Border x:Name="b" Background="{TemplateBinding Background}" CornerRadius="8" Padding="{TemplateBinding Padding}" BorderThickness="1" BorderBrush="Transparent"><ContentPresenter/></Border>
        <ControlTemplate.Triggers>
          <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="Background" Value="$($C.hover)"/></Trigger>
          <Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="$($C.accent)"/></Trigger>
        </ControlTemplate.Triggers>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
  </Window.Resources>
  <Border Background="$($C.bg)" BorderBrush="$($C.line)" BorderThickness="1" CornerRadius="14" Padding="10,10,10,12">
    <StackPanel>
      <Button x:Name="TitleButton" Style="{StaticResource Flat}" HorizontalAlignment="Left" ToolTip="Siteyi aç">
        <TextBlock Text="Yapılacaklar" FontSize="20" FontWeight="SemiBold" Foreground="$($C.fg)"/>
      </Button>
      <ScrollViewer MaxHeight="460" VerticalScrollBarVisibility="Auto" Margin="0,4,0,0"><StackPanel x:Name="Items"/></ScrollViewer>
      <TextBlock x:Name="Note" Margin="9,6,9,0" FontSize="12" TextWrapping="Wrap" Foreground="$($C.muted)" Visibility="Collapsed"/>
    </StackPanel>
  </Border>
</Window>
"@
$W = [Windows.Markup.XamlReader]::Load((New-Object Xml.XmlNodeReader $xaml))
$List = $W.FindName('Items'); $Note = $W.FindName('Note'); $Flat = $W.FindResource('Flat')

function Open-Site {
  $opera = @("$env:LOCALAPPDATA\Programs\Opera GX\opera.exe", "$env:LOCALAPPDATA\Programs\Opera\opera.exe", "$env:ProgramFiles\Opera\opera.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($opera) { Start-Process $opera $Site } else { Start-Process $Site }
}
function Set-Note($text) { $Note.Text = $text; $Note.Visibility = if ($text) { 'Visible' } else { 'Collapsed' } }
function New-Text($text, $size, $color, $weight = 'Normal') {
  $t = New-Object Windows.Controls.TextBlock
  $t.Text = $text; $t.FontSize = $size; $t.FontWeight = $weight; $t.Foreground = Get-Brush $color; $t.TextWrapping = 'Wrap'; $t
}

function Show-Items {
  $List.Children.Clear()
  if (-not $script:items.Count) { $t = New-Text 'Bugün için bir şey yok.' 14 'muted'; $t.Margin = '9,6'; [void]$List.Children.Add($t); return }
  # Sıra sitedekiyle aynı; işaretlenen satır yerinden oynamaz
  foreach ($it in $script:items) {
    $row = New-Object Windows.Controls.DockPanel
    $mark = New-Object Windows.Controls.Grid; $mark.Width = 20; $mark.Height = 20; $mark.Margin = '0,0,11,0'; $mark.VerticalAlignment = 'Top'
    $ring = New-Object Windows.Shapes.Ellipse; $ring.StrokeThickness = 2
    if ($it.done) { $ring.Fill = Get-Brush 'done'; $ring.Stroke = Get-Brush 'done' } else { $ring.Fill = [Windows.Media.Brushes]::Transparent; $ring.Stroke = Get-Brush 'ring' }
    [void]$mark.Children.Add($ring)
    if ($it.done) {
      $p = New-Object Windows.Shapes.Path; $p.Data = [Windows.Media.Geometry]::Parse('M5.5,10.5 L8.7,13.7 L14.5,7'); $p.Stroke = Get-Brush 'bg'
      $p.StrokeThickness = 2; $p.StrokeStartLineCap = 'Round'; $p.StrokeEndLineCap = 'Round'; $p.StrokeLineJoin = 'Round'; [void]$mark.Children.Add($p)
    }
    [Windows.Controls.DockPanel]::SetDock($mark, 'Left'); [void]$row.Children.Add($mark)
    if ($it.note) { $n = New-Text $it.note 12 'muted'; $n.TextWrapping = 'NoWrap'; $n.Margin = '10,2,0,0'; [Windows.Controls.DockPanel]::SetDock($n, 'Right'); [void]$row.Children.Add($n) }
    $name = New-Text $it.text 14 $(if ($it.done) { 'muted' } else { 'fg' })
    if ($it.done) { $name.TextDecorations = [Windows.TextDecorations]::Strikethrough }
    [void]$row.Children.Add($name)
    $b = New-Object Windows.Controls.Button; $b.Style = $Flat; $b.Content = $row; $b.Tag = $it.id
    [Windows.Automation.AutomationProperties]::SetName($b, "$($it.text), $(if ($it.done) { 'yapıldı' } else { 'yapılmadı' })")
    $b.Add_Click({ param($sender) Set-Done $sender.Tag })
    [void]$List.Children.Add($b)
  }
}

function Show-Code {
  $List.Children.Clear()
  $t = New-Text 'Siteye gir, en alttaki "Widget bağla" düğmesine bas ve bu kodu yaz:' 14 'fg'; $t.Margin = '9,4'
  $k = New-Text ($script:code.Substring(0, 3) + ' ' + $script:code.Substring(3)) 30 'accent' 'SemiBold'; $k.Margin = '9,4,9,2'
  [void]$List.Children.Add($t); [void]$List.Children.Add($k)
}

# --- Sunucu: istekler sırayla, pencereyi dondurmadan ---
$script:secret = Read-Secret; $script:code = $null; $script:codeUntil = [DateTime]::MinValue
$script:items = @(); $script:day = $null; $script:shown = ''; $script:last = [DateTime]::MinValue
$script:task = $null; $script:call = $null
$queue = New-Object Collections.Generic.Queue[object]
$http = New-Object Net.Http.HttpClient; $http.Timeout = [TimeSpan]::FromSeconds(15)
$http.DefaultRequestHeaders.Add('apikey', $ApiKey)

function Get-Offset { [int][TimeZoneInfo]::Local.GetUtcOffset([DateTime]::Now).TotalMinutes }
function Send-Next {
  if ($script:task -or -not $queue.Count) { return }
  $script:call = $queue.Dequeue()
  $json = $script:call.body | ConvertTo-Json -Compress
  $script:task = $http.PostAsync($Api + $script:call.name, (New-Object Net.Http.StringContent($json, [Text.Encoding]::UTF8, 'application/json')))
}
function Update-List {
  if ($script:task -or $queue.Count) { return }
  $script:last = [DateTime]::Now
  if (-not $script:secret -or ($script:code -and [DateTime]::Now -gt $script:codeUntil)) { $queue.Enqueue(@{ name = 'widget_start'; body = @{} }) }
  else { $queue.Enqueue(@{ name = 'widget_today'; body = @{ p_secret = $script:secret; p_offset = Get-Offset } }) }
  Send-Next
}
function Set-Done($id) {
  $it = $script:items | Where-Object { $_.id -eq $id }
  if (-not $it) { return }
  $it.done = -not $it.done; $script:shown = ''
  Show-Items
  $queue.Enqueue(@{ name = 'widget_check'; body = @{ p_secret = $script:secret; p_offset = Get-Offset; p_id = $id; p_done = $it.done; p_day = $script:day } })
  Send-Next
}
function Receive-Reply($name, $r) {
  if ($name -eq 'widget_start') {
    $script:secret = $r.secret; $script:code = $r.code; $script:codeUntil = [DateTime]::Now.AddMinutes(14)
    Save-Secret $r.secret; $script:shown = ''; Show-Code; return
  }
  if (-not $r.linked) { if (-not $script:code) { $script:secret = $null; $script:last = [DateTime]::MinValue }; return }
  $script:code = $null
  if ($queue.Count) { return }   # bu arada başka bir işarete basıldı, son cevabı bekle
  $script:day = $r.day; $script:items = @($r.items)
  $now = ConvertTo-Json $script:items -Compress
  if ($now -ne $script:shown -or -not $List.Children.Count) { $script:shown = $now; Show-Items }
}
function Complete-Task {
  if (-not $script:task -or -not $script:task.IsCompleted) { return }
  $t = $script:task; $name = $script:call.name; $script:task = $null
  try {
    if ($t.IsFaulted -or $t.IsCanceled) { throw 'Bağlantı yok. Birazdan yeniden denenecek.' }
    $text = $t.Result.Content.ReadAsStringAsync().Result
    if ([int]$t.Result.StatusCode -eq 404) { throw 'Widget desteği henüz kurulu değil: widget.sql dosyasını Supabase''de çalıştır.' }
    if (-not $t.Result.IsSuccessStatusCode) { throw "Sunucu hatası ($([int]$t.Result.StatusCode)). Birazdan yeniden denenecek." }
    Set-Note ''
    Receive-Reply $name ($text | ConvertFrom-Json)
  } catch {
    Set-Note "$($_.Exception.Message)"
    if ($name -eq 'widget_check') { $queue.Clear(); Set-Note 'İşaret kaydedilemedi. Bağlantı gelince tekrar dene.'; $script:shown = ''; $script:last = [DateTime]::Now.AddSeconds(-15) }
  }
  Send-Next
}

# --- Menü, taşıma, konum ---
$menu = New-Object Windows.Controls.ContextMenu
function Add-Menu($text, $checkable, $checked, $action) {
  $m = New-Object Windows.Controls.MenuItem; $m.Header = $text; $m.IsCheckable = $checkable; $m.IsChecked = $checked; $m.Add_Click($action); [void]$menu.Items.Add($m)
}
Add-Menu 'Yenile' $false $false { $script:last = [DateTime]::MinValue }
Add-Menu 'Hep üstte dursun' $true $S.topmost { param($m) $S.topmost = $m.IsChecked; $W.Topmost = $m.IsChecked; Save-Settings }
Add-Menu 'Bilgisayar açılınca başlasın' $true (Test-Path $Startup) {
  param($m)
  if ($m.IsChecked) {
    $l = (New-Object -ComObject WScript.Shell).CreateShortcut($Startup)
    $l.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $l.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`""
    $l.WindowStyle = 7; $l.Save()
  } else { Remove-Item $Startup -ErrorAction SilentlyContinue }
}
Add-Menu 'Kapat' $false $false { $W.Close() }
$W.ContextMenu = $menu
$W.FindName('TitleButton').Add_Click({ Open-Site })
$W.Add_MouseLeftButtonDown({ try { $W.DragMove(); $S.left = $W.Left; $S.top = $W.Top; Save-Settings } catch {} })

$area = [Windows.SystemParameters]::WorkArea
$W.WindowStartupLocation = 'Manual'; $W.Topmost = $S.topmost
$W.Left = $area.Right - 340; $W.Top = $area.Top + 20
$vl = [Windows.SystemParameters]::VirtualScreenLeft; $vt = [Windows.SystemParameters]::VirtualScreenTop
if ($null -ne $S.left -and $S.left -ge $vl -and $S.left -lt $vl + [Windows.SystemParameters]::VirtualScreenWidth - 60 -and
    $S.top -ge $vt -and $S.top -lt $vt + [Windows.SystemParameters]::VirtualScreenHeight - 60) { $W.Left = $S.left; $W.Top = $S.top }

$timer = New-Object Windows.Threading.DispatcherTimer; $timer.Interval = [TimeSpan]::FromMilliseconds(150)
$timer.Add_Tick({
  Complete-Task
  $every = if ($script:code) { 4 } else { 20 }
  if (([DateTime]::Now - $script:last).TotalSeconds -ge $every) { Update-List }
})
$timer.Start()
[void]$W.ShowDialog()
$timer.Stop(); $mutex.ReleaseMutex()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$window = New-Object System.Windows.Forms.Form
$window.Text = 'Margdarshak  |  Connect Gemini'
$window.StartPosition = 'CenterScreen'
$window.FormBorderStyle = 'FixedDialog'
$window.MaximizeBox = $false
$window.ClientSize = [Drawing.Size]::new(510,285)
$window.Font = [Drawing.Font]::new('Segoe UI',10)
$window.BackColor = [Drawing.Color]::White

function Add-DialogControl($kind,$caption,$x,$y,$width,$height) {
    $control = New-Object "System.Windows.Forms.$kind"
    $control.Text = $caption
    $control.SetBounds($x,$y,$width,$height)
    $window.Controls.Add($control)
    return $control
}
$title = Add-DialogControl 'Label' 'Connect Gemini to Margdarshak' 22 16 470 34
$title.Font = [Drawing.Font]::new('Segoe UI',15,[Drawing.FontStyle]::Bold)
$intro = Add-DialogControl 'Label' 'Paste your Google AI Studio API key. We send one small test to Google and save a working key in this project on your PC.' 24 57 460 48
$keyBox = Add-DialogControl 'TextBox' '' 24 112 462 32
$keyBox.UseSystemPasswordChar = $true
$keyBox.MaxLength = 1024
$notice = Add-DialogControl 'Label' 'Only Gemini settings will change. This does not add funds or switch on billing.' 24 154 460 66
$cancel = Add-DialogControl 'Button' 'Cancel' 226 225 96 38
$cancel.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$connect = Add-DialogControl 'Button' 'Test and save' 334 225 152 38
$connect.BackColor = [Drawing.Color]::FromArgb(16,98,84)
$connect.ForeColor = [Drawing.Color]::White
$connect.FlatStyle = 'Flat'
$window.AcceptButton = $connect
$window.CancelButton = $cancel
$window.Add_Shown({$window.Activate(); $keyBox.Focus() | Out-Null})
$connect.Add_Click({
    if([string]::IsNullOrWhiteSpace($keyBox.Text)) {
        $notice.Text = 'Paste a Gemini API key to continue.'
        return
    }
    $connect.Enabled = $false
    $cancel.Enabled = $false
    $notice.Text = 'Checking with Google. This can take up to a minute.'
    $window.Refresh()
    $worker = New-Object System.Diagnostics.Process
    $result = 5
    try {
        $worker.StartInfo.FileName = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
        $worker.StartInfo.WorkingDirectory = $PSScriptRoot
        $worker.StartInfo.Arguments = 'connect-gemini.js'
        $worker.StartInfo.UseShellExecute = $false
        $worker.StartInfo.CreateNoWindow = $true
        $worker.StartInfo.RedirectStandardInput = $true
        [void]$worker.Start()
        $worker.StandardInput.Write($keyBox.Text.Trim())
        $worker.StandardInput.Close()
        $keyBox.Clear()
        $worker.WaitForExit()
        $result = $worker.ExitCode
    } catch {
        $result = 5
    } finally {
        $keyBox.Clear()
        $worker.Dispose()
    }
    if($result -eq 0) {
        [void][Windows.Forms.MessageBox]::Show($window,'Gemini responded. Your key is saved for this computer. The local preview will pick it up automatically.','Margdarshak')
        $window.Close()
        return
    }
    $notice.Text = switch ($result) {
        2 { 'Google did not confirm the test. Check your key and model access in AI Studio. Nothing was saved.' }
        3 { 'Google reported a quota limit. Check AI Studio usage before retrying. Nothing was saved.' }
        4 { 'Could not reach Google. Check your internet connection and try again. Nothing was saved.' }
        6 { 'A Gemini key is already set in your Windows environment. Update that key and restart the server.' }
        default { 'Setup failed. Check Node.js and project permissions, then reopen this window.' }
    }
    $connect.Enabled = $true
    $cancel.Enabled = $true
})
try { [void]$window.ShowDialog() } finally { $window.Dispose() }

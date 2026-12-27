# A window with the kinds of control that everyday Windows programs use.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -STA -File examples/controls.ps1
param([string]$Title = 'Piko Controls', [ValidateSet('classic', 'modern')][string]$Kind = 'classic')
if ($Kind -eq 'modern') {
    # WPF describes itself to Windows the way recent programs do: no window per control.
    Add-Type -AssemblyName PresentationFramework
    $xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="$Title" Width="560" Height="460" WindowStartupLocation="CenterScreen">
  <StackPanel Margin="16">
    <Menu><MenuItem Header="File" x:Name="FileMenu"><MenuItem Header="Mark as read" x:Name="MarkItem"/></MenuItem></Menu>
    <TextBox x:Name="SearchBox" AutomationProperties.Name="Search" Margin="0,8"/>
    <RichTextBox x:Name="Notes" AutomationProperties.Name="Notes" Height="90"/>
    <CheckBox x:Name="Agree" Content="Agree" Margin="0,8"/>
    <TabControl x:Name="Tabs" Height="70">
      <TabItem Header="First"><TextBlock Text="First page"/></TabItem>
      <TabItem Header="Second"><TextBlock Text="Second page"/></TabItem>
    </TabControl>
    <Button x:Name="Count" Content="Count" Margin="0,8"/>
    <TextBlock x:Name="Status" AutomationProperties.AutomationId="Status" Text="Ready"/>
  </StackPanel>
</Window>
"@
    $window = [Windows.Markup.XamlReader]::Parse($xaml)
    $status = $window.FindName('Status')
    $script:count = 0
    $window.FindName('Count').Add_Click({ $script:count += 1; $status.Text = "Counted $script:count" })
    $window.FindName('MarkItem').Add_Click({ $status.Text = 'Marked as read' })
    $window.FindName('SearchBox').Add_KeyDown({
        param($source, $key)
        if ($key.Key -eq 'Return') { $status.Text = "Found $($source.Text)" }
    })
    [void]$window.ShowDialog()
    return
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
function At($control, $name, $x, $y, $width, $height) {
    $control.Name = $name
    $control.Location = New-Object System.Drawing.Point($x, $y)
    $control.Size = New-Object System.Drawing.Size($width, $height)
    $form.Controls.Add($control)
    $control
}
$form = New-Object System.Windows.Forms.Form
$form.Text = $Title
$form.ClientSize = New-Object System.Drawing.Size(560, 420)
$form.StartPosition = 'CenterScreen'
$notes = At (New-Object System.Windows.Forms.RichTextBox) 'Notes' 20 20 500 90
$notes.AccessibleName = 'Notes'
$notes.Text = 'First line'
$lines = At (New-Object System.Windows.Forms.TextBox) 'Lines' 20 120 500 60
$lines.Multiline = $true
$lines.AccessibleName = 'Lines'
$agree = At (New-Object System.Windows.Forms.CheckBox) 'Agree' 20 190 120 26
$agree.Text = 'Agree'
$colour = At (New-Object System.Windows.Forms.ComboBox) 'Colour' 160 190 160 26
$colour.AccessibleName = 'Colour'
$colour.DropDownStyle = 'DropDownList'
[void]$colour.Items.AddRange(@('Red', 'Honey', 'Blue'))
$status = At (New-Object System.Windows.Forms.Label) 'Status' 20 350 500 26
$status.Text = 'Ready'
# Two rows with the same button, as in every list of things.
foreach ($row in 1, 2) {
    $remove = At (New-Object System.Windows.Forms.Button) 'Remove' (20 + 130 * ($row - 1)) 230 120 28
    $remove.Text = 'Remove'
    $remove.Tag = $row
    $remove.Add_Click({ $status.Text = "Removed row $($this.Tag)" })
}
$ask = At (New-Object System.Windows.Forms.Button) 'Ask' 300 230 120 28
$ask.Text = 'Ask me'
$ask.Add_Click({
    $status.Text = 'Asking'
    $answer = [System.Windows.Forms.MessageBox]::Show($form, 'Keep the changes?', 'Question', 'YesNo')
    $status.Text = "Answer: $answer"
})
$still = At (New-Object System.Windows.Forms.Button) 'Still' 430 230 90 28
$still.Text = 'Nothing'
$agree.Add_CheckedChanged({ $status.Text = "Agreed: $($agree.Checked)" })
[void]$form.ShowDialog()

namespace OpenHand;

internal sealed class PortPickerDialog : Form
{
    private readonly ComboBox _ports = new();

    public PortPickerDialog(
        IReadOnlyList<SerialPortDescriptor> ports,
        string? previouslySelectedPath)
    {
        Text = "Выберите последовательный порт";
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(500, 148);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterParent;

        var label = new Label
        {
            AutoSize = true,
            Location = new Point(16, 18),
            Text = "OpenHand подключится к устройству напрямую через Windows."
        };

        _ports.DropDownStyle = ComboBoxStyle.DropDownList;
        _ports.Location = new Point(16, 49);
        _ports.Size = new Size(468, 28);
        // Items.AddRange вместо DataSource: привязка данных откладывается до создания handle,
        // и SelectedIndex = 0 падал с «Значение '0' недопустимо для 'SelectedIndex'».
        _ports.Items.AddRange(ports.Cast<object>().ToArray());

        var selectedIndex = -1;
        for (var i = 0; i < ports.Count; i++)
        {
            if (string.Equals(ports[i].Path, previouslySelectedPath, StringComparison.OrdinalIgnoreCase))
            {
                selectedIndex = i;
                break;
            }
        }
        if (selectedIndex < 0 && _ports.Items.Count > 0) selectedIndex = 0;
        if (selectedIndex >= 0 && selectedIndex < _ports.Items.Count) _ports.SelectedIndex = selectedIndex;

        var connect = new Button
        {
            Text = "Подключить",
            DialogResult = DialogResult.OK,
            Location = new Point(274, 100),
            Size = new Size(100, 32)
        };
        var cancel = new Button
        {
            Text = "Отмена",
            DialogResult = DialogResult.Cancel,
            Location = new Point(384, 100),
            Size = new Size(100, 32)
        };

        AcceptButton = connect;
        CancelButton = cancel;
        Controls.AddRange([label, _ports, connect, cancel]);
    }

    public SerialPortDescriptor? SelectedPort =>
        _ports.SelectedIndex >= 0 ? _ports.SelectedItem as SerialPortDescriptor : null;
}

import django.core.validators
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("projects", "0002_asset_kind_fx")]

    operations = [
        migrations.AddField(
            model_name="project",
            name="fps",
            field=models.PositiveSmallIntegerField(
                default=30,
                db_default=30,
                validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(60)],
            ),
        ),
    ]
